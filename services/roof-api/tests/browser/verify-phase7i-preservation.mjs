import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {Pool} from 'pg';
import {databaseEnvironment} from '../../dist/src/config.js';
import {withScope} from '../../dist/src/db/scope.js';
import {tenantAWriter,tenantBWriter,tenantAOtherEntity} from '../../dist/tests/helpers/principals.js';

// Capture every existing forced-RLS business table, including private content, before additive migration.
const cfg=databaseEnvironment(),url=new URL(cfg.databaseUrl),mode=process.argv[2];
assert.ok(['before','after'].includes(mode));
assert.ok(cfg.testDatabase&&cfg.testName==='roof_phase1a_test'&&url.hostname==='127.0.0.1'&&url.port===(process.env.ROOF_LOCAL_TEST_PORT??'55439'));
const pool=new Pool({connectionString:cfg.databaseUrl,max:1}),baselineFile='.local/phase7i-preservation-before.json';
try{
 const marker=(await pool.query("SELECT shobj_description(oid,'pg_database') AS marker FROM pg_database WHERE datname=current_database()")).rows[0];
 assert.equal(marker.marker,'roof_phase1a_synthetic');
 const before=mode==='after'?JSON.parse(await fs.readFile(baselineFile,'utf8')):null;
 const tables=before?.tables??(await pool.query("SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='roof_ops' AND c.relkind='r' AND c.relforcerowsecurity AND c.relname NOT LIKE 'identity_%' ORDER BY c.relname")).rows.map(r=>r.relname);
 const snapshots=[],counts={};
 for(const ctx of [tenantAWriter,tenantBWriter,tenantAOtherEntity])await withScope(pool,ctx,async c=>{
  for(const table of tables){assert.match(table,/^[a-z_]+$/);const rows=(await c.query(`SELECT to_jsonb(t)::text AS row FROM roof_ops.${table} t ORDER BY to_jsonb(t)::text`)).rows;
   snapshots.push([ctx.tenantId,ctx.entityId,table,rows]);counts[table]=(counts[table]??0)+rows.length;
  }
 });
 const sha256=createHash('sha256').update(JSON.stringify(snapshots)).digest('hex');
 if(mode==='before'){await fs.writeFile(baselineFile,JSON.stringify({tables,counts,sha256}));console.log(JSON.stringify({captured:true,tables:tables.length,rows:Object.values(counts).reduce((a,b)=>a+b,0),sha256}));}
 else{assert.deepEqual(counts,before.counts);assert.equal(sha256,before.sha256,'Existing preview bytes or business history changed');
  const evidence={verifiedAt:new Date().toISOString(),unchanged:true,fixtureReset:false,tables:tables.length,counts,beforeSha256:before.sha256,afterSha256:sha256,coverage:'All pre-existing forced-RLS business tables in the three retained preview scopes, including private bytes, history and command receipts. Transient identity records excluded.'};
  await fs.writeFile('../../docs/rollout/phase7i-preview-preservation.json',JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify({unchanged:true,tables:tables.length,sha256}));
 }
}finally{await pool.end();}







