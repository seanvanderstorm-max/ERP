/** Synthetic capability qualification only. Not a production issuer or API.
 * A bearer can be stolen or raced, and neither identity nor source provenance
 * is authenticated by this test model. Never log the raw test token. */
import {randomBytes} from 'node:crypto';
import type {Pool} from 'pg';
import {createCaptureScratch} from './capture-qualification.js';
import {databaseEnvironment} from '../../src/config.js';

async function guard(owner:Pool){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Synthetic database required');
 const result=await owner.query("SELECT current_database() AS name,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()");
 if(result.rows[0]?.name!==cfg.testName||result.rows[0]?.marker!==cfg.testMarker)throw Error('Synthetic database marker missing');
}

export async function createCapabilityScratch(owner:Pool){
 const scratch=await createCaptureScratch(owner),q=scratch.q;
 try{
  await guard(owner);
  await owner.query(`
   CREATE TABLE ${q}.capability(
    token_hash bytea PRIMARY KEY, tenant_id uuid NOT NULL, entity_id uuid NOT NULL,
    action text NOT NULL, kind text NOT NULL, receipt_key text NOT NULL, payload_hash bytea NOT NULL,
    expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false,
    used boolean NOT NULL DEFAULT false
   );
   REVOKE ALL ON ${q}.capability FROM PUBLIC,roof_ops_runtime;
   REVOKE ALL ON ${q}.scope,${q}.receipt,${q}.marker,${q}.entry FROM roof_ops_runtime;
   REVOKE ALL ON FUNCTION ${q}.capture(text,text,jsonb) FROM PUBLIC,roof_ops_runtime;
   CREATE FUNCTION ${q}.authorized_capture(p_token text,p_kind text,p_key text,p_response jsonb)
   RETURNS text LANGUAGE plpgsql SECURITY DEFINER
   SET search_path=pg_catalog AS $fn$
   DECLARE cap ${q}.capability%ROWTYPE; locked_cap ${q}.capability%ROWTYPE;
    result text; previous_tenant text; previous_entity text; v_entity_kind text;
   BEGIN
    IF p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' OR p_kind IS NULL OR p_key IS NULL OR p_response IS NULL
       OR octet_length(p_response::text)>524288 THEN
      RAISE EXCEPTION 'capability denied';
    END IF;
    SELECT * INTO cap FROM ${q}.capability WHERE token_hash=sha256(decode(p_token,'hex'));
    IF NOT FOUND OR cap.used OR cap.revoked OR cap.expires_at<=clock_timestamp() OR cap.action<>'capture'
       OR convert_to(cap.kind,'UTF8')<>convert_to(p_kind,'UTF8')
       OR convert_to(cap.receipt_key,'UTF8')<>convert_to(p_key,'UTF8')
       OR cap.payload_hash<>sha256(convert_to(p_response::text,'UTF8')) THEN
      RAISE EXCEPTION 'capability denied';
    END IF;
    previous_tenant:=coalesce(current_setting('app.tenant_id',true),'');
    previous_entity:=coalesce(current_setting('app.entity_id',true),'');
    BEGIN
     PERFORM set_config('app.tenant_id',cap.tenant_id::text,true);
     PERFORM set_config('app.entity_id',cap.entity_id::text,true);
     v_entity_kind:=CASE WHEN p_kind='bulk-import-v1:customers' THEN 'customers'
       WHEN p_kind IN ('bulk-import-v1:properties','bulk-reviewed-properties-v1','bulk-planned-properties-chunk-v1') THEN 'properties'
       WHEN p_kind IN ('bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1') THEN 'jobs' ELSE NULL END;
     IF v_entity_kind IS NULL THEN RAISE EXCEPTION 'capability denied'; END IF;
     PERFORM 1 FROM ${q}.scope WHERE tenant_id=cap.tenant_id AND entity_id=cap.entity_id AND scope.entity_kind=v_entity_kind AND active FOR UPDATE;
     IF NOT FOUND THEN RAISE EXCEPTION 'capability denied'; END IF;
     SELECT * INTO locked_cap FROM ${q}.capability WHERE token_hash=cap.token_hash FOR UPDATE;
     IF NOT FOUND OR locked_cap.used OR locked_cap.revoked OR locked_cap.expires_at<=clock_timestamp()
        OR locked_cap.tenant_id<>cap.tenant_id OR locked_cap.entity_id<>cap.entity_id OR locked_cap.action<>'capture'
        OR convert_to(locked_cap.kind,'UTF8')<>convert_to(p_kind,'UTF8')
        OR convert_to(locked_cap.receipt_key,'UTF8')<>convert_to(p_key,'UTF8')
        OR locked_cap.payload_hash<>sha256(convert_to(p_response::text,'UTF8')) THEN
       RAISE EXCEPTION 'capability denied';
     END IF;
     UPDATE ${q}.capability SET used=true WHERE token_hash=cap.token_hash;
     SELECT ${q}.capture(p_kind,p_key,p_response) INTO result;
     PERFORM set_config('app.tenant_id',previous_tenant,true);
     PERFORM set_config('app.entity_id',previous_entity,true);
    EXCEPTION WHEN OTHERS THEN
     PERFORM set_config('app.tenant_id',previous_tenant,true);
     PERFORM set_config('app.entity_id',previous_entity,true);
     RAISE;
    END;
    RETURN result;
   END $fn$;
   REVOKE ALL ON FUNCTION ${q}.authorized_capture(text,text,text,jsonb) FROM PUBLIC;
   GRANT EXECUTE ON FUNCTION ${q}.authorized_capture(text,text,text,jsonb) TO roof_ops_runtime;
  `);
 }catch(error){await scratch.dispose();throw error;}
 return scratch;
}

/** Issuance is performed by the test owner, never the synthetic runtime. */
export async function issueTestCapability(owner:Pool,schema:string,scope:{tenantId:string;entityId:string},kind:string,key:string,response:unknown,options:{expired?:boolean;revoked?:boolean}={}){
 if(!/^p7y_synthetic_[0-9a-f]{16}$/.test(schema))throw Error('Invalid synthetic schema');
 await guard(owner);
 const token=randomBytes(32).toString('hex'),q=`"${schema}"`;
 await owner.query(`INSERT INTO ${q}.capability(token_hash,tenant_id,entity_id,action,kind,receipt_key,payload_hash,expires_at,revoked)
  VALUES(sha256(decode($1,'hex')),$2,$3,'capture',$4,$5,sha256(convert_to($6::jsonb::text,'UTF8')),clock_timestamp()+($7::int * interval '1 second'),$8)`,
  [token,scope.tenantId,scope.entityId,kind,key,JSON.stringify(response),options.expired?-1:60,!!options.revoked]);
 return token;
}
