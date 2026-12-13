import {materialAllowances} from './material-allowances.js';
import {laborHours} from './labor-hours.js';
import {supplementMargin} from './supplement-margin.js';
import {cashCostTiming} from './cash-cost-timing.js';
import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {mapRow} from '../records/repository.js';
import {costRetained} from './packet.js';
import {fail} from '../purchasing/issuance-contract.js';
export async function varianceTrace(c:PoolClient,now:RequestContext,job:V,source:V){
 const raw=(await c.query('SELECT * FROM roof_ops.cost_record WHERE id=$1 AND job_id=$2 AND branch_id=$3',[source.recordId,job.id,job.branchId])).rows[0];
 const retained=raw&&(await costRetained(c,mapRow(raw))).effective;
 if(!retained||retained.versionId!==source.versionId||retained.sha256!==source.sha256)fail('COST_INTEGRITY',503,'Reviewed job budget changed');
 const {packet,data}=retained.snapshot,calc=packet.calculation;
 const changes=packet.records.flatMap((record:V)=>{
   const ref=record.effective,s=ref?.snapshot;
   return s?.kind==='change'&&s.data.budgetVersionId===data.budgetVersionId&&s.data.effectiveOn<=data.asOf?[{id:ref.id,versionId:ref.versionId,title:s.data.title,date:s.data.effectiveOn,amountCents:s.packet.calculation.deltaCents}]:[];
 });
 return {materialAllowances:materialAllowances(packet,data.asOf),originalCents:calc.originalBudgetCents,changeCents:calc.approvedChangeCents,laborHours:laborHours(packet,data.asOf),supplementMargin:await supplementMargin(c,now,job,data.asOf),cashCostTiming:await cashCostTiming(c,now,job,packet,data.asOf),changes};
}