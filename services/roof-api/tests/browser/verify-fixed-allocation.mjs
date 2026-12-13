import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

assert.equal(process.argv[2],'P7FC');
const browser=fileURLToPath(new URL('./verify-service-commercial.mjs',import.meta.url));
for(const scenario of ['P7FC','P7FC_ALLOCATION']){
  const run=spawnSync(process.execPath,[browser,scenario],{stdio:'inherit',windowsHide:true});
  if(run.error)throw run.error;
  assert.equal(run.status,0,'Browser check failed for '+scenario);
}
