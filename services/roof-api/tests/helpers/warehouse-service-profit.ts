import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {billingSetup} from './service-billing-cases.js';
import {openingValues} from './service-ticket-fixture.js';
import {texasAccountingDay} from './cost-fixture.js';
import {equipmentPayables} from './equipment-payable-fixture.js';
import {opPin} from './warehouse-job-stock.js';
import type {warehouse} from './warehouse.js';
export async function warehouseServiceProfit(f:Awaited<ReturnType<typeof warehouse>>){
  const p=await equipmentPayables(f),job=p.otherJob,now=new Date().toISOString(),cutoff=now.slice(0,10),stockDay=texasAccountingDay(now);
  // Freeze a real reviewed installation variance before the subsequent warranty ticket and its costs.
  const variance=(await p.native.createCost('variance',p.native.varianceData,'initial-installation-cost')).result.record;
  await p.native.acceptCost(variance.id);const original=await p.native.getCost(variance.id);
  const equip=await f.save('register_equipment',{tag:'SERVICE-VAN',serial:'SV-9',name:'Service vehicle',ownership:'owned',ownerReference:'Fleet 9',custodianId:f.reviewer.subject,
    location:'Fort Worth yard',at:'2025-02-01T11:00:00Z'});
  const bill=await p.bill('3000','SERVICE-FUEL');
  const expense=await f.save('allocate_equipment_expense',{equipment:opPin(equip),billLine:bill,jobId:job,expenseType:'fuel',amountCents:'3000',evidence:'Technician vehicle task'});
  const ep=await f.save('prepare_equipment_job_handoff',{jobId:job,cutoff:stockDay,evidence:'Service vehicle control'}),equipment=await f.save('accept_equipment_job_handoff',{proposal:opPin(ep),review:'Confirmed service trip expense.'},'reviewer');
  const stock=await f.seedStock('ROOF-FLASH',{unit:'piece',usable:'10',damaged:'0',thirdParty:'0'}),sp={stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256};
  const open=await f.save('establish_opening_stock',{...sp,reason:'Measured flashing.'}),pp=await f.save('propose_stock_cost_policy',{itemClass:'Service flashing',method:'moving_average',effectiveDate:'2026-01-01',evidence:'Service stock policy'});
  const policy=await f.save('approve_stock_cost_policy',{proposal:opPin(pp),review:'Controller reviewed cost.'},'reviewer'),classification=await f.save('classify_stock_sku',{...sp,policy:opPin(policy),effectiveDate:'2026-01-02',evidence:'Flashing stock class'});
  await f.save('value_opening_stock',{opening:opPin(open),classification:opPin(classification),supportedQuantity:'10',amountCents:'12000',evidence:'Flashing opening register'},'reviewer');
  const hold=await f.save('reserve_job_stock',{opening:opPin(open),jobId:job,quantity:'2',demandReference:'Callback flashing',effectiveDate:stockDay,dueDate:stockDay}),pick=await f.save('pick_reserved_stock',{reservation:opPin(hold),quantity:'2',effectiveDate:stockDay,evidence:'Callback pick'});
  const issue=await f.save('issue_picked_stock',{pick:opPin(pick),quantity:'2',costCode:'roof',effectiveDate:stockDay,evidence:'Field receipt'}),value=await f.save('value_moving_average_issue',{issue:opPin(issue),classification:opPin(classification),evidence:'Service job issue'});
  const inventory=await f.save('handoff_inventory_job_cost',{source:opPin(value),evidence:'Service material issuance reviewed.'},'reviewer');
  const app=createApp({pool:f.pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.admin}),path='/v1/jobs/'+job.id+'/service-tickets';
  const post=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>app.inject({method:'POST',url:path+suffix,payload,headers:{authorization:actor,'idempotency-key':key}});
  const openTicket=async()=>{const r=await post('',{jobRevision:job.revision,values:openingValues});assert.equal(r.statusCode,201,r.body);return r.json().ticket;};
  let t,expenseSource;
  try{
    // Existing native service fixture creates actual billed labor $66.50 and observed invoice net of credit $70.00.
    const scenario=await billingSetup({app,f:{open:openTicket,path,post}},'P7FL');
    const resp=await scenario.post('service_expense',await scenario.command({category:'Other',spentOn:cutoff,vendor:'Fleet card',reference:'SERVICE-FUEL line 1',costCents:3000,purpose:'Native service observation of fuel for callback'}));
    assert.equal(resp.statusCode,201,resp.body);const native=resp.json().event;expenseSource={id:native.id,sha256:native.sha256};
    const position=(await scenario.get('/position')).json();t={id:scenario.ticket.id,positionSha256:position.positionSha256};
  }finally{await app.close();}
  const sections='/v1/jobs/'+p.job.id+'/roof-sections',created=await f.post(sections,{jobRevision:p.job.revision,values:{name:'Original north roof',location:'North face',roofSystem:'Built-up'}});
  assert.equal(created.statusCode,201,created.body);const section=created.json().section;
  const linked=await f.post(sections+'/'+section.id+'/observations/service_link',{expectedRevision:section.revision,expectedSha256:section.latestSha256,
    values:{ticket:t.id,relationship:'Warranty',reason:'Callback repair at original installation'}});assert.equal(linked.statusCode,201,linked.body);
  return {payables:p,job,ticket:t,inventory,equipment,equipmentLine:opPin(expense),serviceCost:expenseSource,cutoff,section,originalJob:p.job,
    originalCostCents:original.effectiveRecord?.packet.calculation.reviewedCandidateCents??original.packet.calculation.reviewedCandidateCents};
}
