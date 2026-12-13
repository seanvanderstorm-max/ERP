import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {analysisFixture} from './helpers/job-analysis.js';
import {cashCostTiming} from '../src/job-costs/cash-cost-timing.js';
test('P9HN Show costs recorded before the next promised collection',async()=>{
 const db=await setupDatabase();try{const f=await analysisFixture(db),r=await f.read();
 assert.equal(r!.trace!.cashCostTiming.next,null);const {incurredCosts}=await import('../src/job-costs/cash-cost-timing.js');
 const source=(date:string,dir:number)=>({id:date,effective:{versionId:'e',snapshot:{kind:'source',data:{accountingDate:date,reference:'INV',issueId:null},packet:{calculation:{direction:dir,totalCents:'500'}}}}});
 const costs=incurredCosts({records:[source('2026-01-01',-1),source('2026-02-01',1)]},'2026-01-12');assert.equal(costs.length,1);assert.equal(costs[0].cents,'-500');assert.equal(costs[0].unmatched,true);
 }finally{await db.close();}
});