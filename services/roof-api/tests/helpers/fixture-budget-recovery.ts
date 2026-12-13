import assert from 'node:assert/strict';
import {Pool} from 'pg';
import {createHash,randomUUID} from 'node:crypto';
import {budgetFixture,budgetPath,budgetPin} from './fixture-budget.js';
import {seedActualBudget} from './fixture-budget-actuals.js';
import {verifyRestore} from '../../scripts/verify-restore.js';
import {databaseEnvironment} from '../../src/config.js';
import {withScope} from '../../src/db/scope.js';
import {budgetPreservation} from '../../src/operating-budgets/manifest.js';
import {writeBudget} from '../../src/operating-budgets/service.js';
import {createRecord} from '../../src/commands/receipt.js';
import {createApp} from '../../src/http/app.js';

export async function verifyApprovedBudgetRecovery(){
  const f=await budgetFixture();let restored:Pool|undefined,app:ReturnType<typeof createApp>|undefined;
  try{
    const {head,action,data}=await seedActualBudget(f,'P9CG'),key=randomUUID();
    const response=await f.postBudget(action,data,head,'admin',key);assert.equal(response.statusCode,201,response.body);
    const saved=response.json().event,url=budgetPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.csv?sha256='+saved.sha256;
    const file=await f.get(url);assert.equal(file.statusCode,200,file.body);
    const original=await withScope(f.pool,f.admin,c=>budgetPreservation(c,f.admin),true);
    assert.ok(original&&original.workbooks.length===1);
    const request={kind:'customers' as const,key:'restore-owner-record',payload:{displayName:'Synthetic budget recovery customer'}};
    const created=await createRecord(f.pool,f.admin,request);assert.equal(created.replayed,false);
    const proof=await verifyRestore({context:f.admin,request,replaceSyntheticSchema:true,collectionCoverage:{mode:'legacy_not_checked'}});
    assert.equal(proof.cashMatch,true);
    const config=databaseEnvironment(),connection=new URL(config.databaseUrl);connection.pathname='/'+config.restoreName;
    restored=new Pool({connectionString:connection.href});
    const recovered=await withScope(restored,f.admin,c=>budgetPreservation(c,f.admin),true);assert.deepEqual(recovered,original);
    const replay=await writeBudget(restored,f.admin,{action,data,workbook:budgetPin(head)},key);
    assert.equal(replay.replayed,true);assert.equal(replay.event!.sha256,saved.sha256);
    app=createApp({pool:restored,authenticate:async()=>f.admin});
    const download=await app.inject({url,headers:{authorization:'synthetic-recovery'}});assert.equal(download.statusCode,200,download.body);
    assert.deepEqual(download.rawPayload,file.rawPayload);
    assert.equal(createHash('sha256').update(download.rawPayload).digest('hex'),saved.result.csvSha256);
  }finally{await app?.close();await restored?.end();await f.close();}
}
