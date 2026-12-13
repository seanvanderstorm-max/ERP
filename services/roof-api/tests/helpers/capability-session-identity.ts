/** Synthetic feasibility experiment only. A distinct PostgreSQL login per
 * member is NOT how the production shared pool operates. No production DDL. */
import {randomBytes} from 'node:crypto';
import {Pool} from 'pg';
import type {Pool as PgPool} from 'pg';
import {databaseEnvironment} from '../../src/config.js';
import {createLiveAuthorizationScratch} from './capability-live-authorization.js';

async function guard(owner:PgPool){
 const cfg=databaseEnvironment();
 if(!cfg.testDatabase||cfg.testName!=='roof_phase2a_test')throw Error('Synthetic database required');
 const result=await owner.query("SELECT current_database() AS name, shobj_description(oid,'pg_database') AS marker, host(inet_server_addr()) AS address FROM pg_database WHERE datname=current_database()");
 const row=result.rows[0];
 if(row?.name!==cfg.testName||row?.marker!==cfg.testMarker||!['127.0.0.1','::1'].includes(row?.address))throw Error('Marked loopback synthetic database required');
 return cfg;
}

export async function createSessionIdentityScratch(owner:PgPool,admin:PgPool,memberA:string,memberB:string){
 const cfg=await guard(owner);await guard(admin);
 const ownerAddress=new URL(cfg.migrationUrl),adminAddress=new URL(process.env.ROOF_SYNTHETIC_ADMIN_URL??'');
 if(ownerAddress.hostname!=='127.0.0.1'||adminAddress.hostname!==ownerAddress.hostname||adminAddress.port!==ownerAddress.port||adminAddress.pathname!==ownerAddress.pathname)throw Error('Synthetic admin must target the same loopback test database');
 const scratch=await createLiveAuthorizationScratch(owner),roles:string[]=[],pools:Pool[]=[];
 const suffix=randomBytes(8).toString('hex');
 const specs=[{name:`p7ac_a_${suffix}`,member:memberA},{name:`p7ac_b_${suffix}`,member:memberB}];
 const dispose=async()=>{
  await Promise.all(pools.map(pool=>pool.end()));
  try{await scratch.dispose();}finally{
   for(const name of roles.reverse()){
    await guard(admin);
    await admin.query(`DROP ROLE "${name}"`);
   }
  }
 };
 try{
  for(const spec of specs){
   await guard(admin);
   const password=randomBytes(32).toString('hex');
   await admin.query(`CREATE ROLE "${spec.name}" LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT`);
   roles.push(spec.name);
   const url=new URL(cfg.migrationUrl);url.username=spec.name;url.password=password;
   pools.push(new Pool({connectionString:url.toString(),max:1}));
  }
  const q=scratch.q;
  await owner.query(`
   CREATE TABLE ${q}.login_binding(role_oid oid PRIMARY KEY,member_id uuid NOT NULL);
   REVOKE ALL ON ${q}.login_binding FROM PUBLIC,roof_ops_runtime;
   REVOKE ALL ON FUNCTION ${q}.member_capture(text,text,text,jsonb) FROM PUBLIC,roof_ops_runtime;
   CREATE FUNCTION ${q}.session_capture(p_token text,p_kind text,p_key text,p_response jsonb)
   RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $fn$
   DECLARE expected uuid; actual uuid; result text;
   BEGIN
    SELECT b.member_id INTO expected FROM ${q}.login_binding b
     WHERE b.role_oid=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname=session_user) FOR SHARE;
    IF NOT FOUND OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'identity denied'; END IF;
    SELECT member_id INTO actual FROM ${q}.capability WHERE token_hash=sha256(decode(p_token,'hex'));
    IF NOT FOUND OR actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'identity denied'; END IF;
    SELECT ${q}.member_capture(p_token,p_kind,p_key,p_response) INTO result;
    -- The inner gate now holds the capability row lock; recheck to prevent a
    -- concurrent owner edit between the first lookup and capture.
    SELECT member_id INTO actual FROM ${q}.capability WHERE token_hash=sha256(decode(p_token,'hex'));
    IF NOT FOUND OR actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'identity denied'; END IF;
    RETURN result;
   END $fn$;
   REVOKE ALL ON FUNCTION ${q}.session_capture(text,text,text,jsonb) FROM PUBLIC,roof_ops_runtime;
  `);
  for(const spec of specs){
   await owner.query(`INSERT INTO ${q}.login_binding(role_oid,member_id) SELECT oid,$1 FROM pg_catalog.pg_roles WHERE rolname=$2`,[spec.member,spec.name]);
   await owner.query(`GRANT USAGE ON SCHEMA ${q} TO "${spec.name}"`);
   await owner.query(`GRANT EXECUTE ON FUNCTION ${q}.session_capture(text,text,text,jsonb) TO "${spec.name}"`);
  }
  return {...scratch,pools,names:specs.map(s=>s.name),dispose};
 }catch(error){await dispose();throw error;}
}
