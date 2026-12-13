import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

assert.equal(process.argv[2],'P7FA');
for(const [file,scenario] of [
  ['verify-service-commercial.mjs','P7FA'],
  ['verify-service-ticket.mjs','P7FA_MATERIAL'],
  ['verify-service-ticket.mjs','P7FA_RETURN']
]){
  const browser=fileURLToPath(new URL('./'+file,import.meta.url));
  const run=spawnSync(process.execPath,[browser,scenario],{stdio:'inherit',windowsHide:true});
  if(run.error)throw run.error;
  assert.equal(run.status,0,'Browser check failed for '+scenario);
}
