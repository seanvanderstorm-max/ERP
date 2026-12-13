import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {collectionMember} from '../claim-collections/collection-job-journal.js';
import {baseTable,type V} from '../claims/amendment-base.js';
import {contractFactHistory,contractFactTable,factVisibility,workpaperCorrupt} from './contract-facts.js';
import {signedJobBasePreservation} from './signed-job-base.js';
import {obligationHistory} from './performance-obligations.js';
import {policyPreservation,policyTable} from './recognition-policies.js';
import {policyReviewPreservation} from './policy-reviews.js';
import {assignmentHistory,assignmentTable} from './policy-assignments.js';
import {changeTable,changeHistory,changeVisible} from './signed-changes.js';
import {priceHistory,bridgeVisibility} from './price-bridge.js';
import {pendingChangeTable,pendingPreservation} from './pending-changes.js';
import {observedCostTable,costSourcePreservation} from './observed-costs.js';
import {inventoryHistory,inventoryAccess} from './cost-inventory.js';
import {classificationHistory,classAccess} from './cost-classification.js';
import {materialPreservation} from './material-costs.js';
import {costAdjustmentHistory} from './cost-adjustment-journal.js';
import {commitmentTable,commitmentPreservation} from './observed-commitments.js';
import {billingSourcePreservation,billingSourceTable} from './billing-sources.js';
import {handoffPreservation} from './controller-handoff.js';
import {closePreservation} from './cutoff-closes.js';
import {rollforwardPreservation} from './period-rollforwards.js';
import {itemPreservation} from './reconciling-items.js';
import {controlPreservation} from './external-controls.js';
import {positionPreservation} from './contract-positions.js';
import {subcontractTable,subcontractPreservation} from './subcontract-retainage-comparison.js';
import {treatmentPreservation} from './customer-retainage-treatment.js';
import {billingPreservation,billingTable} from './billing-reconciliation.js';
import {ceilingHistory,ceilingVisible} from './ceiling-journal.js';
import {measurementHistory,measurementVisible} from './measurement-journal.js';
import {acceptanceHistory,acceptanceVisible} from './customer-acceptance-journal.js';
import {lossHistory,lossVisible} from './loss-review-journal.js';
import {forecastHistory,forecastAccess} from './forecast-basis.js';
import {retainedAdjustmentAccess} from './cost-adjustments.js';

export async function workpaperPreservation(c:PoolClient,ctx:RequestContext){
  if(!ctx.grants.includes('jobs:read'))return {};
  const hasBases=ctx.grants.includes('contracts:read')&&(await c.query('SELECT 1 FROM '+baseTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasPolicies=ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+policyTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasPending=ctx.grants.includes('contracts:read')&&ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+pendingChangeTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasCosts=ctx.grants.includes('contracts:read')&&ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+observedCostTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasCommitments=ctx.grants.includes('contracts:read')&&ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+commitmentTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasBilling=ctx.grants.includes('contracts:read')&&ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+billingSourceTable+' WHERE branch_id=ANY($1::uuid[]) UNION ALL SELECT 1 FROM '+billingTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  const hasSubcontracts=ctx.grants.includes('contracts:read')&&ctx.grants.includes('finance:read')&&(await c.query('SELECT 1 FROM '+subcontractTable+' WHERE branch_id=ANY($1::uuid[]) LIMIT 1',[ctx.branchIds])).rowCount;
  if(!hasSubcontracts&&!hasBases&&!hasPolicies&&!hasPending&&!hasCosts&&!hasCommitments&&!hasBilling)return {};
  const now=await collectionMember(c,ctx,['finance:export']);requireGrant(now,'finance:export');
  if(!now.grants.includes('jobs:read'))return {};
  const bases=hasBases&&now.grants.includes('contracts:read')?await signedJobBasePreservation(c,now):[],facts:V[]=[],obligations:V[]=[],assignments:V[]=[];
  const policies=hasPolicies&&now.grants.includes('finance:read')?await policyPreservation(c,now.branchIds):[];
  const reviews=await policyReviewPreservation(c,policies);
  const changes:V[]=[],bridges:V[]=[],pending=hasPending?await pendingPreservation(c,now):[];
  const costSources=hasCosts?await costSourcePreservation(c,now):[],costInventories:V[]=[],classes:V[]=[],materials:V[]=[],adjustments:V[]=[];
  const billingSources=hasBilling?await billingSourcePreservation(c,now):[],billings=hasBilling?await billingPreservation(c,now):[];
  const subcontractHoldEvents=hasSubcontracts?await subcontractPreservation(c,now):[];
  const handoffs=hasBilling?await handoffPreservation(c,now):[];
  const closes=hasBilling?await closePreservation(c,now):[];
  const rollforwards=hasBilling?await rollforwardPreservation(c,now):[];
  const itemEvents=hasBilling?await itemPreservation(c,now):[];
  const controls=hasBilling?await controlPreservation(c,now):[];
  const positions=hasBilling?await positionPreservation(c,now):[];
  const treatments=hasBilling?await treatmentPreservation(c,now):[];
  const commitments=hasCommitments?await commitmentPreservation(c,now):[],forecasts:V[]=[],losses:V[]=[],acceptances:V[]=[],measurements:V[]=[],ceilings:V[]=[];
  if(bases.length&&now.grants.includes('finance:read')){
    const registers=(await c.query('SELECT e.change_id,j.id,j.branch_id,j.customer_id FROM '+changeTable+' e JOIN roof_ops.job j ON '+
      '(j.tenant_id,j.entity_id,j.id,j.branch_id,j.customer_id)=(e.tenant_id,e.entity_id,e.job_id,e.branch_id,e.customer_id) WHERE e.revision=1 AND j.branch_id=ANY($1::uuid[]) ORDER BY j.id,e.change_id',[now.branchIds])).rows;
    for(const j of registers)for(const r of await changeHistory(c,{id:j.id,branchId:j.branch_id,customerId:j.customer_id},j.change_id)){
      changes.push(changeVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:{id:r.event.id,jobId:j.id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
    }
    const jobs=(await c.query('SELECT e.job_id,e.branch_id,e.customer_id,j.branch_id AS current_branch,j.customer_id AS current_customer FROM '+contractFactTable+
      ' e JOIN roof_ops.job j ON (e.tenant_id,e.entity_id,e.job_id)=(j.tenant_id,j.entity_id,j.id) WHERE e.revision=1 AND e.branch_id=ANY($1::uuid[]) ORDER BY e.job_id',[now.branchIds])).rows;
    for(const job of jobs){
      if(job.branch_id!==job.current_branch||job.customer_id!==job.current_customer)return workpaperCorrupt();
      const history=await contractFactHistory(c,job.job_id),maps=await obligationHistory(c,job.job_id,history);
      const cutoffs=(await c.query('SELECT cutoff::text AS day FROM '+assignmentTable+' WHERE job_id=$1 AND revision=1 ORDER BY cutoff',[job.job_id])).rows;
      const dated:Awaited<ReturnType<typeof assignmentHistory>>=[];
      const currentJob={id:job.job_id,branchId:job.branch_id,customerId:job.customer_id};
      for(const r of await measurementHistory(c,currentJob))measurements.push(measurementVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
        {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
      for(const r of await acceptanceHistory(c,currentJob))acceptances.push(acceptanceVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
        {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
      materials.push(...await materialPreservation(c,now,currentJob));
      for(const row of cutoffs){
        const a=await assignmentHistory(c,currentJob,row.day,maps);dated.push(...a);
        const inventories=await inventoryHistory(c,currentJob,row.day,a);
        for(const r of inventories){const access=inventoryAccess(now,r);costInventories.push(access.visible?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true,summary:access.summary});}
        const classRows=await classificationHistory(c,currentJob,row.day,a,inventories);
        for(const r of classRows){const access=classAccess(now,r);classes.push(access.visible?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true,summary:access.summary});}
        const adjustmentRows=await costAdjustmentHistory(c,currentJob,row.day,classRows);
        for(const r of adjustmentRows.records){const access=retainedAdjustmentAccess(now,adjustmentRows,r);adjustments.push(access.visible?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true,summary:access.summary});}
        for(const r of await ceilingHistory(c,currentJob,row.day))ceilings.push(ceilingVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
        for(const r of await lossHistory(c,currentJob,row.day))losses.push(lossVisible(now,r)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
        for(const r of await forecastHistory(c,currentJob,row.day)){const access=forecastAccess(now,r);forecasts.push(access.visible?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true,summary:access.summary});}
        for(const r of await priceHistory(c,currentJob,row.day,a)){const access=bridgeVisibility(now,r);bridges.push(access.visible?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:job.job_id,revision:r.event.revision,sha256:r.event.sha256,restricted:true,summary:access.summary});}
      }
      for(const [records,out] of [[history,facts],[maps,obligations],[dated,assignments]] as const){
        for(const r of records)out.push(factVisibility(now,r.source)?{event:r.event,requestKey:r.requestKey,requestSha256:r.requestSha256}:
          {id:r.event.id,jobId:r.event.jobId,revision:r.event.revision,sha256:r.event.sha256,restricted:true});
      }
    }
  }
  return {...(bases.length?{jobSignedBaseEvents:bases}:{}),...(facts.length?{wipContractFactEvents:facts}:{}),...(obligations.length?{wipObligationEvents:obligations}:{}),
    ...(policies.length?{wipPolicyEvents:policies}:{}),...(reviews.length?{wipPolicyReviewEvents:reviews}:{}),...(assignments.length?{wipPolicyAssignmentEvents:assignments}:{}),
    ...(changes.length?{wipSignedChangeEvents:changes}:{}),...(bridges.length?{wipPriceBridgeEvents:bridges}:{}),...(pending.length?{wipPendingChangeEvents:pending}:{}),
    ...(costSources.length?{wipObservedCostEvents:costSources}:{}),...(costInventories.length?{wipCostInventoryEvents:costInventories}:{}),...(classes.length?{wipCostClassificationEvents:classes}:{}),
    ...(materials.length?{wipMaterialCostEvents:materials}:{}),...(adjustments.length?{wipCostAdjustmentEvents:adjustments}:{}),
    ...(commitments.length?{wipCommitmentSourceEvents:commitments}:{}),...(forecasts.length?{wipForecastDetailEvents:forecasts}:{}),...(losses.length?{wipLossReviewEvents:losses}:{}),...(acceptances.length?{wipCustomerAcceptanceEvents:acceptances}:{}),...(measurements.length?{wipMeasurementReviewEvents:measurements}:{}),...(ceilings.length?{wipCeilingReviewEvents:ceilings}:{}),...(billingSources.length?{wipBillingSourceEvents:billingSources}:{}),...(subcontractHoldEvents.length?{wipSubcontractRetainageSourceEvents:subcontractHoldEvents}:{}),...(handoffs.length?{wipControllerHandoffReceipts:handoffs}:{}),...(closes.length?{wipCutoffCloseEvents:closes}:{}),...(rollforwards.length?{wipPeriodRollforwardEvents:rollforwards}:{}),...(itemEvents.length?{wipReconcilingItemEvents:itemEvents}:{}),...(controls.length?{wipExternalControlEvents:controls}:{}),...(positions.length?{wipContractPositionEvents:positions}:{}),...(treatments.length?{wipCustomerRetainageTreatmentEvents:treatments}:{}),...(billings.length?{wipBillingReconciliationEvents:billings}:{})};
}
