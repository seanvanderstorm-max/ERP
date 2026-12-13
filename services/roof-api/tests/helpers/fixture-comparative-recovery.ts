import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createHash,randomUUID} from 'node:crypto';
import {comparativeFixture,comparativePath,comparativePin} from './fixture-comparative.js';
import {seedComparativeCash} from './fixture-comparative-cash.js';
import {verifyRestore} from '../../scripts/verify-restore.js';
import {databaseEnvironment} from '../../src/config.js';
import {withScope} from '../../src/db/scope.js';
import {comparisonPreservation} from '../../src/comparative-statements/manifest.js';
import {writeComparison} from '../../src/comparative-statements/service.js';
import {createRecord} from '../../src/commands/receipt.js';
import {createApp} from '../../src/http/app.js';

export async function verifyComparativeRecovery(){
  const f=await comparativeFixture();let restored:Pool|undefined,app:ReturnType<typeof createApp>|undefined;
  try{
    const {head,action,data}=await seedComparativeCash(f,'P9DN'),key=randomUUID();
    const response=await f.postComparison(action,data,head,'admin',key);assert.equal(response.statusCode,201,response.body);
    const saved=response.json().event,url=comparativePath+'/'+saved.workbookId+'/exports/'+saved.revision+'.json?sha256='+saved.sha256;
    const file=await f.get(url);assert.equal(file.statusCode,200,file.body);
    const original=await withScope(f.pool,f.admin,c=>comparisonPreservation(c,f.admin),true);
    assert.ok(original&&original.workbooks.length===1);
    const request={kind:'customers' as const,key:'restore-owner-record',payload:{displayName:'Synthetic comparative recovery customer'}};
    const created=await createRecord(f.pool,f.admin,request);assert.equal(created.replayed,false);
    const proof=await verifyRestore({context:f.admin,request,replaceSyntheticSchema:true,collectionCoverage:{mode:'legacy_not_checked'}});
    assert.equal(proof.cashMatch,true);
    const config=databaseEnvironment(),connection=new URL(config.databaseUrl);connection.pathname='/'+config.restoreName;
    restored=new Pool({connectionString:connection.href});
    const recovered=await withScope(restored,f.admin,c=>comparisonPreservation(c,f.admin),true);assert.deepEqual(recovered,original);
    const replay=await writeComparison(restored,f.admin,{action,data,workbook:comparativePin(head)},key);
    assert.equal(replay.replayed,true);assert.equal(replay.event!.sha256,saved.sha256);
    app=createApp({pool:restored,authenticate:async()=>f.admin});
    const download=await app.inject({url,headers:{authorization:'synthetic-recovery'}});assert.equal(download.statusCode,200,download.body);
    assert.deepEqual(download.rawPayload,file.rawPayload);
    assert.equal(createHash('sha256').update(download.rawPayload).digest('hex'),saved.result.jsonSha256);
  }finally{await app?.close();await restored?.end();await f.close();}
}
