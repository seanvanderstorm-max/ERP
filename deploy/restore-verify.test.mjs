import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,chmodSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve,relative,isAbsolute,sep} from 'node:path';
import {spawnSync} from 'node:child_process';

// All PostgreSQL commands are test doubles. No database or network is used.
const bash=process.env.ROOF_BASH??(process.platform==='win32'?'C:/Program Files/Git/bin/bash.exe':'/bin/bash');
const posix=p=>process.platform==='win32'?p.replace(/\\/g,'/').replace(/^([A-Za-z]):/,(_,d)=>'/'+d.toLowerCase()):p;
const target=posix(resolve('deploy/restore-verify.sh'));
const token='0123456789abcdef0123456789abcdef';
const psql=String.raw`#!/usr/bin/env bash
for q; do :; done
db="$5"
printf '%s\n' "$q" >> "$TRACE_FILE"
case "$q" in
  'SELECT d.oid'*)
    if [[ "$SCENARIO" == 'identity-error' ]]; then exit 7; fi
    if [[ "$SCENARIO" == 'collision' ]]; then printf '777|someone_else|\n'; exit 0; fi
    state=$(cat "$STATE_FILE" 2>/dev/null || true)
    case "$state" in
      unmarked) printf '123|roof_ops_owner|\n' ;;
      marked) printf '123|roof_ops_owner|roofus-restore-drill:%s\n' "$NONCE" ;;
      changed) printf '456|roof_ops_owner|roofus-restore-drill:%s\n' "$NONCE" ;;
    esac ;;
  'CREATE DATABASE'*)
    if [[ "$SCENARIO" == 'create-error' ]]; then exit 6; fi
    printf unmarked > "$STATE_FILE" ;;
  'COMMENT ON DATABASE'*)
    if [[ "$SCENARIO" == 'mark-error' ]]; then exit 5; fi
    printf marked > "$STATE_FILE" ;;
  'DROP DATABASE'*)
    if [[ "$SCENARIO" == 'drop-error' ]]; then exit 4; fi
    printf dropped > "$STATE_FILE" ;;
  'SELECT tablename'*)
    if [[ "$SCENARIO" == 'table-query-error' ]]; then exit 3; fi
    if [[ "$SCENARIO" == 'empty-tables' ]]; then exit 0; fi
    if [[ "$SCENARIO" == 'missing-required' ]]; then printf 'branch\nlegal_entity\ntenant\n'; exit 0; fi
    printf 'branch\nlegal_entity\nschema_migration\ntenant\n'
    if [[ "$SCENARIO" == 'extra-restored-table' && "$db" == *roofus_restore_* ]]; then printf 'z_extra\n'; fi ;;
  'SELECT count(*)'*)
    if [[ "$SCENARIO" == 'count-query-error' ]]; then exit 2; fi
    if [[ "$SCENARIO" == 'malformed-count' ]]; then printf 'not-a-count\n'; exit 0; fi
    if [[ "$SCENARIO" == 'row-mismatch' && "$db" == *roofus_restore_* ]]; then printf '2\n'; else printf '1\n'; fi ;;
  *) printf 'Unexpected SQL: %s\n' "$q" >&2; exit 9 ;;
esac
`;
const restore=String.raw`#!/usr/bin/env bash
if [[ "$SCENARIO" == 'restore-error' ]]; then exit 2; fi
if [[ "$SCENARIO" == 'identity-changed' ]]; then printf changed > "$STATE_FILE"; fi
`;

function fixture(scenario,brokenChecksum=false){
 const root=mkdtempSync(join(tmpdir(),'roofus-restore-test-')),bin=join(root,'bin'),backups=join(root,'backups');
 mkdirSync(bin);mkdirSync(backups);
 function executable(name,body){const path=join(bin,name);writeFileSync(path,body);chmodSync(path,0o755);}
 executable('psql',psql);executable('pg_restore',restore);executable('od',`#!/usr/bin/env bash\nprintf '${token}\\n'\n`);
 const dump=Buffer.from('synthetic dump'),name='roofus-20261031-000000.dump';
 writeFileSync(join(backups,name),dump);
 writeFileSync(join(backups,name+'.sha256'),`${brokenChecksum?'0'.repeat(64):createHash('sha256').update(dump).digest('hex')}  ${name}\n`);
 const trace=join(root,'trace'),state=join(root,'state');
 const run=spawnSync(bash,['--noprofile','--norc','-c','export PATH="$1:$PATH"; exec bash "$2"','test',posix(bin),target],{
  encoding:'utf8',timeout:30000,env:{...process.env,SCENARIO:scenario,NONCE:token,TRACE_FILE:posix(trace),STATE_FILE:posix(state),DATABASE_URL:'postgres://runtime:synthetic@127.0.0.1:5432/roofus',POSTGRES_PASSWORD:'synthetic',BACKUP_DIR:posix(backups)}
 });
 const log=()=>{try{return readFileSync(trace,'utf8');}catch{return '';}};
 return {run,log,close(){const r=relative(resolve(tmpdir()),root);assert.ok(r.startsWith('roofus-restore-test-')&&!r.startsWith('..'+sep)&&!isAbsolute(r));rmSync(root,{recursive:true,force:true});}};
}
function runCase(name,fn,broken=false){const f=fixture(name,broken);try{assert.ifError(f.run.error);fn(f.run,f.log());}finally{f.close();}}

test('restore drill only drops its uniquely named, verified scratch database',()=>runCase('success',(r,log)=>{
 assert.equal(r.status,0,r.stderr+'\n'+r.stdout);
 assert.match(r.stdout,/PASS restore/);assert.match(r.stdout,/row contents, permissions and full disaster recovery are not verified/);
 assert.match(log,new RegExp(`CREATE DATABASE "roofus_restore_${token}"`));
 assert.match(log,new RegExp(`DROP DATABASE "roofus_restore_${token}"`));
 assert.doesNotMatch(log,/roofus_restore_check/);
}));

test('collision, creation failure and unverified ownership never drop a database',()=>{
 for(const scenario of ['collision','identity-error','create-error','mark-error','identity-changed'])runCase(scenario,(r,log)=>{
  assert.notEqual(r.status,0,scenario);assert.doesNotMatch(r.stdout,/PASS restore/);assert.doesNotMatch(log,/DROP DATABASE/);
 });
});

test('a failed restore, query, count, schema or cleanup cannot report success',()=>{
 for(const scenario of ['restore-error','table-query-error','count-query-error','malformed-count','empty-tables','missing-required','extra-restored-table','row-mismatch','drop-error'])runCase(scenario,(r,log)=>{
  assert.notEqual(r.status,0,scenario);assert.doesNotMatch(r.stdout,/PASS restore/);
  if(scenario!=='drop-error')assert.match(log,/DROP DATABASE/);
 });
});

test('checksum failure stops before scratch creation',()=>runCase('success',(r,log)=>{
 assert.notEqual(r.status,0);assert.match(r.stdout,/checksum mismatch/);assert.doesNotMatch(log,/CREATE DATABASE|DROP DATABASE/);
},true));
