/** Synthetic-only experiment: tests authorization freshness, not caller identity
 * or a production issuer. The bearer still authorizes whoever possesses it. */
import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {databaseEnvironment} from '../../src/config.js';
import {createCapabilityScratch} from './capability-qualification.js';

async function guard(pool:Pool){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Synthetic database required');
 const result=await pool.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
 if(result.rows[0]?.name!==cfg.testName||result.rows[0]?.marker!==cfg.testMarker)throw Error('Synthetic database marker missing');
}

export async function createLiveAuthorizationScratch(owner:Pool){
 const scratch=await createCapabilityScratch(owner),q=scratch.q;
 try{
  await guard(owner);
  await owner.query(`
   ALTER TABLE ${q}.capability ADD COLUMN member_id uuid, ADD COLUMN branch_id uuid, ADD COLUMN required_grant text;
   CREATE TABLE ${q}.authorization_member(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,member_id uuid NOT NULL,disabled boolean NOT NULL DEFAULT false,branch_ids uuid[] NOT NULL,grants text[] NOT NULL,PRIMARY KEY(tenant_id,entity_id,member_id));
   CREATE TABLE ${q}.authorization_branch(tenant_id uuid NOT NULL,entity_id uuid NOT NULL,branch_id uuid NOT NULL,disabled boolean NOT NULL DEFAULT false,PRIMARY KEY(tenant_id,entity_id,branch_id));
   REVOKE ALL ON ${q}.authorization_member,${q}.authorization_branch FROM PUBLIC,roof_ops_runtime;
   REVOKE EXECUTE ON FUNCTION ${q}.authorized_capture(text,text,text,jsonb) FROM PUBLIC,roof_ops_runtime;
   CREATE FUNCTION ${q}.member_capture(p_token text,p_kind text,p_key text,p_response jsonb)
   RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
   DECLARE cap ${q}.capability%ROWTYPE; locked_cap ${q}.capability%ROWTYPE; previous_tenant text; previous_entity text; result text;
   BEGIN
    IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' OR p_kind IS NULL OR p_key IS NULL OR p_response IS NULL OR octet_length(p_response::text)>524288 THEN RAISE EXCEPTION 'authorization denied'; END IF;
    SELECT * INTO cap FROM ${q}.capability WHERE token_hash=sha256(decode(p_token,'hex'));
    IF NOT FOUND OR cap.member_id IS NULL OR cap.branch_id IS NULL OR cap.required_grant IS DISTINCT FROM 'jobs:create'
       OR p_kind IS DISTINCT FROM 'bulk-import-v1:jobs' THEN RAISE EXCEPTION 'authorization denied'; END IF;
    previous_tenant:=coalesce(current_setting('app.tenant_id',true),''); previous_entity:=coalesce(current_setting('app.entity_id',true),'');
    BEGIN
     PERFORM set_config('app.tenant_id',cap.tenant_id::text,true); PERFORM set_config('app.entity_id',cap.entity_id::text,true);
     PERFORM 1 FROM ${q}.authorization_member m JOIN ${q}.authorization_branch b
      ON b.tenant_id=m.tenant_id AND b.entity_id=m.entity_id AND b.branch_id=cap.branch_id
      WHERE m.tenant_id=cap.tenant_id AND m.entity_id=cap.entity_id AND m.member_id=cap.member_id
       AND NOT m.disabled AND NOT b.disabled AND cap.branch_id=ANY(m.branch_ids) AND cap.required_grant=ANY(m.grants)
      FOR SHARE OF m,b;
     IF NOT FOUND THEN RAISE EXCEPTION 'authorization denied'; END IF;
     SELECT * INTO locked_cap FROM ${q}.capability WHERE token_hash=cap.token_hash FOR UPDATE;
     IF NOT FOUND OR locked_cap.tenant_id IS DISTINCT FROM cap.tenant_id OR locked_cap.entity_id IS DISTINCT FROM cap.entity_id
       OR locked_cap.member_id IS DISTINCT FROM cap.member_id OR locked_cap.branch_id IS DISTINCT FROM cap.branch_id
       OR locked_cap.required_grant IS DISTINCT FROM cap.required_grant THEN RAISE EXCEPTION 'authorization denied'; END IF;
     SELECT ${q}.authorized_capture(p_token,p_kind,p_key,p_response) INTO result;
     PERFORM set_config('app.tenant_id',previous_tenant,true); PERFORM set_config('app.entity_id',previous_entity,true);
    EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.tenant_id',previous_tenant,true); PERFORM set_config('app.entity_id',previous_entity,true); RAISE;
    END;
    RETURN result;
   END $fn$;
   REVOKE ALL ON FUNCTION ${q}.member_capture(text,text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION ${q}.member_capture(text,text,text,jsonb) TO roof_ops_runtime;
  `);
 }catch(error){await scratch.dispose();throw error;}
 return scratch;
}

/** Issuer and membership decisions are test-owner-only, not a live service. */
export async function issueMemberCapability(owner:Pool,schema:string,scope:{tenantId:string;entityId:string},memberId:string,branchId:string,key:string,response:unknown){
 if(!/^p7y_synthetic_[0-9a-f]{16}$/.test(schema))throw Error('Invalid synthetic schema');
 await guard(owner);const token=randomBytes(32).toString('hex'),q=`"${schema}"`;
 await owner.query(`INSERT INTO ${q}.capability(token_hash,tenant_id,entity_id,action,kind,receipt_key,payload_hash,expires_at,member_id,branch_id,required_grant)
  VALUES(sha256(decode($1,'hex')),$2,$3,'capture','bulk-import-v1:jobs',$4,sha256(convert_to($5::jsonb::text,'UTF8')),clock_timestamp()+interval '1 minute',$6,$7,'jobs:create')`,
  [token,scope.tenantId,scope.entityId,key,JSON.stringify(response),memberId,branchId]);
 return token;
}
