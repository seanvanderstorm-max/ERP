import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {cp,mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {promisify} from 'node:util';

const script=fileURLToPath(import.meta.url);
if(process.argv[1]&&path.resolve(process.argv[1])===script){
  if(process.argv[2]==='P6Q')await import('./verify-phase6q-overview.mjs');
  else if(process.argv[2]==='P6T')await import('./verify-phase6t-overview.mjs');
  else throw Error('Expected an overview verification phase.');
}

// The earlier overview suites write screenshots and a dated report relative to
// their working directory. Keep those outputs separate from accepted release evidence.
export async function verifyEarlierOverviewSuites(){
  const parent=path.resolve(tmpdir()),prefix='roofus-overview-compat-',scratch=await mkdtemp(path.join(parent,prefix));
  const run=promisify(execFile),cwd=path.join(scratch,'services','roof-api');
  try{
    await mkdir(cwd,{recursive:true});await mkdir(path.join(scratch,'docs','rollout'),{recursive:true});
    await cp(path.resolve('../../dist'),path.join(scratch,'dist'),{recursive:true});
    for(const phase of ['P6Q','P6T']){
      const runResult=await run(process.execPath,[script,phase],{cwd,env:process.env,windowsHide:true,timeout:180000});
      const result=JSON.parse(runResult.stdout.trim().split(/\r?\n/).at(-1));
      assert.equal(result.phase,phase);assert.deepEqual(result.errors,[]);assert.ok(result.checks.length>=7);
      console.log(phase+' standalone overview passed '+result.checks.length+' checks on the current release.');
    }
  }finally{
    assert.equal(path.dirname(scratch),parent);assert.ok(path.basename(scratch).startsWith(prefix));
    await rm(scratch,{recursive:true,force:true});
  }
}
