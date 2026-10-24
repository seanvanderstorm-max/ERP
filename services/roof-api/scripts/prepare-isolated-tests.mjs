import {readFile,writeFile} from 'node:fs/promises';
import {Pool} from 'pg';
const base=new URL(process.env.DATABASE_URL??'');
if(base.hostname!=='127.0.0.1'||base.port!=='55439'||base.pathname!=='/roof_phase1a_test')throw Error('Existing workspace synthetic cluster required');
await readFile('.local/SYNTHETIC-ONLY','utf8');const secrets=JSON.parse(await readFile('.local/admin.json','utf8'));
const admin=new Pool({host:'127.0.0.1',port:55439,user:'postgres',password:secrets.password,database:'postgres'});
try{
  for(const [name,marker] of [['roof_phase2a_test','roof_phase2a_synthetic'],['roof_phase2a_restore','roof_phase2a_synthetic_restore']]){
    const existing=(await admin.query("SELECT pg_get_userbyid(datdba) AS owner,shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=$1",[name])).rows[0];
    if(existing){if(existing.owner!=='roof_ops_owner'||existing.marker!==marker)throw Error('Existing test target does not have the expected owner/marker');}
    else{await admin.query(`CREATE DATABASE ${name} OWNER roof_ops_owner`);await admin.query(`COMMENT ON DATABASE ${name} IS '${marker}'`);}
    const target=new Pool({host:'127.0.0.1',port:55439,user:'postgres',password:secrets.password,database:name});try{await target.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');}finally{await target.end();}
  }
  const runtime=new URL(process.env.DATABASE_URL),owner=new URL(process.env.MIGRATION_DATABASE_URL);runtime.pathname='/roof_phase2a_test';owner.pathname='/roof_phase2a_test';
  await writeFile('.local/test.env',`DATABASE_URL=${runtime.href}\nMIGRATION_DATABASE_URL=${owner.href}\nROOF_TEST_DATABASE=roof_phase2a_synthetic\n`);
  console.log('Prepared isolated marker-verified CRM test and restore databases. Preview records unchanged.');
}finally{await admin.end();}
