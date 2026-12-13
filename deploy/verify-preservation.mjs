// Run inside the hosted app. Print hashes/counts only; never connection strings or private rows.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import pg from 'pg';
const [mode,file]=process.argv.slice(2),hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
assert.ok(['before','after'].includes(mode)&&/^\/backups\/(?:phase6[cdefghijklmnopqrstuvwxyz]|phase7[abcdefghijklmnopqr])-[a-z0-9-]+\.json$/.test(file));
const url=new URL(process.env.DATABASE_URL);url.username='postgres';url.password=process.env.POSTGRES_PASSWORD;
assert.ok(url.password,'Backup operator credentials required');
const pool=new pg.Pool({connectionString:url.href,max:1}),c=await pool.connect();
try{
 await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
 const before=mode==='after'?JSON.parse(await fs.readFile(file,'utf8')):null;
 const names=before?.tables.map(t=>t.name)??(await c.query("SELECT tablename FROM pg_tables WHERE schemaname='roof_ops' AND tablename NOT LIKE 'identity_%' AND tablename<>'schema_migration' ORDER BY tablename")).rows.map(r=>r.tablename);
 const tables=[];
 for(const name of names){assert.match(name,/^[a-z_]+$/);const rows=(await c.query(`SELECT to_jsonb(t)::text AS row FROM roof_ops.${name} t ORDER BY to_jsonb(t)::text`)).rows;tables.push({name,count:rows.length,sha256:hash(rows)});}
 const members=(await c.query('SELECT * FROM roof_ops.identity_member ORDER BY id')).rows.map(({grants,updated_at,...r})=>({id:r.id,structureSha256:hash(r),grants:[...grants].sort()}));
 await c.query('COMMIT');
 if(mode==='before'){await fs.writeFile(file,JSON.stringify({tables,members}),{flag:'wx',mode:0o600});}
 else{assert.deepEqual(tables,before.tables,'Existing hosted business records/history/private bytes changed');for(const member of before.members){const now=members.find(m=>m.id===member.id);assert.ok(now&&now.structureSha256===member.structureSha256,'Hosted membership scope or identity changed');assert.ok(member.grants.every(g=>now.grants.includes(g)),'Existing hosted grant was removed');}}
 console.log(JSON.stringify({mode,unchanged:mode==='after',tables:tables.length,rows:tables.reduce((n,t)=>n+t.count,0),sha256:hash(tables),members:members.length}));
}finally{c.release();await pool.end();}







