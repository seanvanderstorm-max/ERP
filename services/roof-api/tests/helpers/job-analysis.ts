import type {Pool} from 'pg';
import {costFixture,texasAccountingDay} from './cost-fixture.js';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import {jobBudgetActuals} from '../../src/job-costs/budget-actuals.js';
export async function analysisFixture(db:{pool:Pool;owner:Pool}){
 const day=texasAccountingDay(),f=await costFixture(db,day);
 const who=await provisionMembership(db.owner,{issuer:'https://job-analysis.example.test',subject:'controller',tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],grants:[...operatingGrants],operator:'fixture',reason:'Read accepted job costs'});
 const ctx={...f.writer,subject:who.id,grants:[...operatingGrants]};
 const change=(await f.createCost('change',f.changeData)).result.record;
 await f.acceptCost(change.id);
 const variance=(await f.createCost('variance',f.varianceData)).result.record;
 await f.acceptCost(variance.id);
 const read=async(jobId=f.job.id,cutoff=day)=>(await jobBudgetActuals(db.pool,ctx,{cutoff,jobId})).items[0];
 return {...f,ctx,day,read,change,variance};
}