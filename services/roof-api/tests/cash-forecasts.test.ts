import assert from 'node:assert/strict';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {receiptPng,receiptScanner} from './helpers/material-receipt-fixture.js';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {cashFixture,cashPath,openingData} from './helpers/cash-planning-fixture.js';
test('P9A opens thirteen Texas cash weeks only after an independent signed observation is reviewed',async()=>{
  const f=await cashFixture();try{
    assert.equal((await f.get(cashPath+'/forms','counter')).statusCode,403);
    assert.equal((await f.submit('propose_opening',{...openingData,openingCents:'1'})).statusCode,400);
    assert.equal((await f.submit('propose_opening',{...openingData,startOn:'2026-01-06'})).statusCode,400);
    const key=randomUUID(),r=await f.submit('propose_opening',openingData,null,'admin',key);assert.equal(r.statusCode,201,r.body);
    const draft=r.json().event,detail=cashPath+'/'+draft.planId;
    assert.equal((await f.get(detail)).json().plan.openingCents,null);assert.deepEqual((await f.get(detail)).json().plan.weeks,[]);
    assert.equal((await f.submit('approve_opening',{reason:'Self approval'},draft)).statusCode,409);
    assert.equal((await f.submit('approve_opening',{reason:'Mismatch'}, {...draft,sha256:'a'.repeat(64)},'reviewer')).statusCode,409);
    const race=await Promise.all(['First review','Second review'].map(reason=>f.submit('approve_opening',{reason},draft,'reviewer')));
    assert.deepEqual(race.map(x=>x.statusCode).sort(),[201,409]);
    const replay=await f.submit('propose_opening',openingData,null,'admin',key);assert.equal(replay.statusCode,200);assert.deepEqual(replay.json().event,draft);
    assert.equal((await f.submit('propose_opening',{...openingData,title:'Changed'},null,'admin',key)).statusCode,409);
    const {plan,history}= (await f.get(detail)).json();assert.equal(plan.status,'active');assert.equal(plan.weeks.length,13);assert.equal(plan.weeks[12].endOn,'2026-04-05');
    for(const w of plan.weeks)assert.equal(w.endingCents,'0');assert.equal(history[1].priorSha256,history[0].sha256);
    for(const {sha256,...event} of history)assert.equal(proposalHash(event),sha256);
    assert.equal((await f.get(cashPath+'?limit=1')).json().items[0].id,plan.id);
    const customer=(await createRecord(f.db.pool,f.admin,{kind:'customers',key:randomUUID(),payload:{displayName:'Cash fixture customer'}})).result.record;
    const property=(await createRecord(f.db.pool,f.admin,{kind:'properties',key:randomUUID(),payload:{customerId:customer.id,addressLine1:'44 Synthetic Way',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
    const job=(await createRecord(f.db.pool,f.admin,{kind:'jobs',key:randomUUID(),payload:{customerId:customer.id,propertyId:property.id,branchId:f.admin.branchIds[0]!,number:'CASH-EVIDENCE',name:'Opening proof job'}})).result.record;
    const file=(await uploadDocument(f.db.pool,f.admin,{jobId:job.id,key:randomUUID(),filename:'opening.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
    const evidence={jobId:job.id,documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256};
    const docData={...openingData,title:'Overdrawn operating cash',evidenceKind:'private_document',openingCents:'-9901',evidence};
    assert.equal((await f.submit('propose_opening',{...docData,evidence:{...evidence,sha256:'b'.repeat(64)}})).statusCode,409);
    const proposed=await f.saveCash('propose_opening',docData),approved=await f.saveCash('approve_opening',{reason:'Matched even the overdraft to the private statement.'},proposed,'reviewer');
    assert.equal((await f.get(cashPath+'/'+approved.planId)).json().plan.weeks[12].endingCents,'-9901');
    const outsider=await f.get(detail,'other');assert.ok([403,404].includes(outsider.statusCode));assert.ok(!outsider.body.includes(openingData.title));
    await withScope(f.db.owner,f.admin,async c=>{await c.query('UPDATE roof_ops.identity_member SET branch_ids=ARRAY[branch_ids[1]] WHERE id=$1',[f.admin.subject]);});
    assert.equal((await f.get(detail)).statusCode,403);assert.equal((await f.submit('propose_opening',openingData,null,'admin',key)).statusCode,403);
  }finally{await f.close();}
});

test('P9B projects dated signed cash by Texas week, preserves cents and separates scenario assumptions',async()=>{
  const f=await cashFixture();try{
    let h=await f.active();const d={label:'Customer check',direction:'inflow',amountCents:'10001',date:'2026-01-11',confidence:'committed',reason:'Written cash timing'};
    assert.equal((await f.submit('add_manual_cash',{...d,amountCents:'-1'},h)).statusCode,400);
    h=await f.saveCash('add_manual_cash',d,h);
    h=await f.saveCash('add_manual_cash',{...d,label:'Materials',direction:'outflow',amountCents:'5001',date:'2026-01-12',confidence:'expected'},h);
    h=await f.saveCash('add_manual_cash',{...d,label:'Optional sale',amountCents:'200',confidence:'scenario'},h);
    const {plan}=(await f.get(cashPath+'/'+h.planId)).json();
    assert.equal(plan.lines.length,3);assert.equal(plan.weeks[0].endingCents,'10001');assert.equal(plan.weeks[1].endingCents,'5000');
    assert.equal(plan.weeks[1].scenarioEndingCents,'5200');assert.equal(plan.weeks[12].endingCents,'5000');
    assert.ok(plan.lines.every((r:any)=>r.revision===1&&r.sha256.length===64));
  }finally{await f.close();}
});

import {forecastInvoice} from './helpers/fixture-cash-invoice.js';
test('P9C uses the exact accepted native customer invoice balance and prevents duplicate collection plans',async()=>{
 const f=await cashFixture();try{const source=await forecastInvoice(f.db),h=await f.active(),url=cashPath+'/sources?kind=invoice&jobId='+source.jobId;
   const rows=(await f.get(url)).json().items;assert.equal(rows[0].id,source.invoice.id);assert.equal(rows[0].amountCents,'54000');
   const d={invoice:rows[0].pin,date:source.day,confidence:'expected'};
   assert.equal((await f.submit('plan_invoice_receipt',{...d,invoice:{...d.invoice,basisSha256:'0'.repeat(64)}},h)).statusCode,409);
   const e=await f.saveCash('plan_invoice_receipt',d,h),detail=(await f.get(cashPath+'/'+e.planId)).json().plan;
   assert.equal(detail.lines[0].amountCents,'54000');assert.equal(detail.lines[0].source.versionId,source.versionId);
   assert.equal((await f.submit('plan_invoice_receipt',d,e)).statusCode,409);
 }finally{await f.close();}
});

import {forecastPromise} from './helpers/fixture-cash-promise.js';
test('P9D assigns only the outstanding promised portion to its later collection date',async()=>{
 const f=await cashFixture();try{const inv=await forecastPromise(f,'2026-01-05'),h=await f.active();
   const options=async(kind:string)=>(await f.get(cashPath+'/sources?kind='+kind+'&jobId='+inv.jobId)).json().items;
   const receipt=await f.saveCash('plan_invoice_receipt',{invoice:(await options('invoice'))[0].pin,date:inv.day,confidence:'expected'},h);
   const l=(await f.get(cashPath+'/'+receipt.planId)).json().plan.lines[0],d={line:{id:l.id,revision:l.revision,sha256:l.sha256},promise:(await options('promise'))[0].pin,reason:'Written confirmation'};
   const revised=await f.saveCash('retime_collection_promise',d,receipt),plan=(await f.get(cashPath+'/'+receipt.planId)).json().plan;
   assert.equal(plan.weeks[0].inflowCents,'44000');assert.equal(plan.weeks[1].inflowCents,'10000');assert.equal(plan.weeks[12].endingCents,'54000');
   assert.equal((await f.submit('retime_collection_promise',d,revised)).statusCode,409);
 }finally{await f.close();}
});

test('P9E separates insurer and homeowner dates without adding a second invoice receivable',async()=>{
 const f=await cashFixture();try{const inv=await forecastInvoice(f.db,'2026-01-05'),h=await f.active();
 const r=(await f.get(cashPath+'/sources?kind=invoice&jobId='+inv.jobId)).json().items[0];
 const e=await f.saveCash('plan_invoice_receipt',{invoice:r.pin,date:inv.day,confidence:'expected'},h);
 const l=(await f.get(cashPath+'/'+e.planId)).json().plan.lines[0],d={line:{id:l.id,revision:l.revision,sha256:l.sha256},carrierCents:'40000',carrierDate:'2026-01-05',homeownerDate:'2026-01-13',reason:'Reconciled the stated payment shares.'};
 assert.equal((await f.submit('split_invoice_payers',{...d,carrierCents:'54000'},e)).statusCode,409);
 const result=await f.saveCash('split_invoice_payers',d,e),plan=(await f.get(cashPath+'/'+result.planId)).json().plan;
 assert.equal(plan.weeks[0].inflowCents,'40000');assert.equal(plan.weeks[1].inflowCents,'14000');assert.equal(plan.lines.length,2);assert.equal(plan.weeks[12].endingCents,'54000');
 assert.equal((await f.submit('plan_invoice_receipt',{invoice:r.pin,date:inv.day,confidence:'expected'},result)).statusCode,409);
 }finally{await f.close();}
});

import {createNativeCollectionApplication} from './helpers/collection-native-application.js';
test('P9F limits funded milestones to unbilled scope and supersedes overlapping expected cash when another invoice arrives',async()=>{
 const f=await cashFixture();try{const inv=await forecastInvoice(f.db,'2026-01-05'),h=await f.active();
 const source=async(kind:string)=>(await f.get(cashPath+'/sources?kind='+kind+'&jobId='+inv.jobId)).json().items;
 const a=(await source('milestone'))[0],doc=(await source('document'))[0],{label,...fundingEvidence}=doc;
 const d={authority:a.pin,milestoneKey:a.milestones[0].key,date:inv.day,amountCents:'54000',fundingEvidence,reason:'Funding confirmation on file'};
 assert.equal(a.milestones[0].availableCents,'54000');assert.equal((await f.submit('plan_funded_milestone',{...d,amountCents:'54001'},h)).statusCode,409);
 let e=await f.saveCash('plan_funded_milestone',d,h);assert.equal((await f.submit('plan_funded_milestone',d,e)).statusCode,409);
 e=await f.saveCash('plan_invoice_receipt',{invoice:(await source('invoice'))[0].pin,date:inv.day,confidence:'expected'},e);
 const fresh=(await inv.f.createBilling('invoice',inv.f.invoiceData(inv.basis,'BILLING-SECOND','20000','1600'),'second-forecast-invoice')).result.record;
 await inv.f.acceptBilling(fresh.id);
 e=await f.saveCash('plan_invoice_receipt',{invoice:(await source('invoice')).find((v:any)=>v.id===fresh.id).pin,date:inv.day,confidence:'expected'},e);
 const plan=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(plan.weeks[0].inflowCents,'108000');assert.equal(plan.lines.find((l:any)=>l.sourceKind==='milestone').amountCents,'32400');
 }finally{await f.close();}
 const cash=await cashFixture(),priorPosting=process.env.ROOF_AR_SHADOW_POSTING;try{
  process.env.ROOF_AR_SHADOW_POSTING='synthetic_only';
  const c=await createNativeCollectionApplication(cash.db),invoice=(await cash.get(cashPath+'/sources?kind=invoice&jobId='+c.job.id)).json().items.find((r:any)=>r.id===c.invoice.id);
  assert.ok(invoice);assert.equal(invoice.reservedCents,c.appliedCents);assert.equal(BigInt(invoice.amountCents),BigInt(invoice.grossCents)-BigInt(c.appliedCents));
  assert.equal(invoice.applications.length,1);
  const h=await cash.saveCash('plan_invoice_receipt',{invoice:invoice.pin,date:c.invoice.data.documentDate,confidence:'expected'},await cash.active());
  assert.equal(h.result.changes[0].amountCents,invoice.amountCents);
 }finally{if(priorPosting===undefined)delete process.env.ROOF_AR_SHADOW_POSTING;else process.env.ROOF_AR_SHADOW_POSTING=priorPosting;await cash.close();}
});

import {forecastBillFixture} from './helpers/fixture-cash-bill.js';
test('P9G schedules one outstanding native vendor bill at its supported payable amount',async()=>{
 const f=await cashFixture();try{const v=await forecastBillFixture(f.db),bill=await v.prepareBill(),h=await f.active();
   const rows=(await f.get(cashPath+'/sources?kind=bill&jobId='+v.jobId)).json().items,chosen=rows.find((r:any)=>r.id===bill.bill.id);
   assert.ok(chosen);assert.equal(chosen.amountCents,bill.bill.packet.calculation.totalCents);
   const d={bill:chosen.pin,date:v.day,confidence:'committed'},e=await f.saveCash('plan_vendor_payment',d,h);
   assert.equal((await f.submit('plan_vendor_payment',d,e)).statusCode,409);
   const plan=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(plan.lines[0].amountCents,chosen.amountCents);assert.equal(plan.lines[0].direction,'outflow');
 }finally{await f.close();}
});

import {forecastPlanVolume} from './helpers/fixture-cash-volume.js';
test('P9H nets a supplier commitment against its real allocated bill in either entry order',async()=>{
 const f=await cashFixture();try{const fixture=await forecastBillFixture(f.db),plan1=await f.active(),plan2=await f.active();
 const get=async(kind:string)=>(await f.get(cashPath+'/sources?kind='+kind+'&jobId='+fixture.jobId)).json().items[0];
 const original=await get('purchase');assert.equal(original.matchedBillCents,'0');
 const order=await f.saveCash('plan_purchase_commitment',{purchase:original.pin,date:fixture.day,confidence:'committed'},plan1);
 await fixture.prepareBill();const bill=await get('bill'),updated=await get('purchase');assert.ok(BigInt(updated.matchedBillCents)>0n);
 const d={bill:bill.pin,date:fixture.day,confidence:'expected'};await f.saveCash('plan_vendor_payment',d,order);
 const b=await f.saveCash('plan_vendor_payment',d,plan2);assert.equal((await f.submit('plan_purchase_commitment',{purchase:original.pin,date:fixture.day,confidence:'committed'},b)).statusCode,409);
 await f.saveCash('plan_purchase_commitment',{purchase:updated.pin,date:fixture.day,confidence:'committed'},b);
 for(const head of [plan1,plan2]){const plan=(await f.get(cashPath+'/'+head.planId)).json().plan;
   assert.equal(plan.lines.find((l:any)=>l.sourceKind==='purchase').amountCents,updated.amountCents);assert.equal(plan.lines.find((l:any)=>l.sourceKind==='bill').amountCents,bill.amountCents);
   assert.equal(BigInt(updated.amountCents)+BigInt(updated.matchedBillCents),BigInt(original.grossCents));}
 const late=await forecastPlanVolume(f),seen=new Set<string>();let afterId:string|null=null;
 do{const url:string=cashPath+'?limit=100'+(afterId?'&afterId='+afterId:'');
   const [first,second]=await Promise.all([f.get(url),f.get(url,'reviewer')]);assert.equal(first.statusCode,200,first.body);
   const page:{items:{id:string}[];nextAfterId:string|null}=first.json();assert.deepEqual(page,second.json());for(const row of page.items){assert.ok(!seen.has(row.id));seen.add(row.id);}
   afterId=page.nextAfterId;
 }while(afterId);assert.ok(seen.has(late.lateId));assert.ok(seen.size>=2003);
 assert.equal((await f.get(cashPath+'/'+late.lateId)).json().history.length,2);
 }finally{await f.close();}
});

import {forecastDocument} from './helpers/fixture-cash-document.js';
async function payrollCase(f:Awaited<ReturnType<typeof cashFixture>>){const evidence=(await forecastDocument(f)).pin;
 return {reference:'Payroll 26-01',periodStart:'2025-12-29',periodEnd:'2026-01-04',payDate:'2026-01-09',netPayCents:'80000',withholdingCents:'18000',employerTaxCents:'7000',evidence,reason:'Signed gross-to-net summary'};}
test('P9I schedules net pay once and keeps employee and employer remittances out of the pay-run outflow',async()=>{
 const f=await cashFixture();try{const p=await f.active(),d=await payrollCase(f);
 assert.equal((await f.submit('schedule_payroll',{...d,payDate:'2025-12-22'},p)).statusCode,400);
 const h=await f.saveCash('schedule_payroll',d,p);assert.equal((await f.submit('schedule_payroll',{...d,reference:' Payroll 26-01 '},h)).statusCode,409);
 const plan=(await f.get(cashPath+'/'+h.planId)).json().plan;assert.equal(plan.weeks[0].outflowCents,'80000');assert.equal(plan.lines[0].source.withholdingCents,'18000');
 }finally{await f.close();}
});

test('P9J reserves separately dated payroll withholding, employer tax and supported non-payroll tax without overusing a component',async()=>{
 const f=await cashFixture();try{const d=await payrollCase(f),h=await f.saveCash('schedule_payroll',d,await f.active()),p=(await f.get(cashPath+'/'+h.planId)).json().plan.lines[0],
 v={payroll:{id:p.id,revision:p.revision,sha256:p.sha256},kind:'employee_withholding',date:'2026-01-14',amountCents:'18000',reason:'Remit withheld funds'};
 let e=await f.saveCash('schedule_payroll_remittance',v,h);assert.equal((await f.submit('schedule_payroll_remittance',{...v,amountCents:'1'},e)).statusCode,409);
 e=await f.saveCash('schedule_payroll_remittance',{...v,kind:'employer_tax',amountCents:'7000'},e);
 e=await f.saveCash('schedule_tax_remittance',{reference:'Separate TX business tax',date:v.date,amountCents:'4500',evidence:d.evidence,reason:'Other tax requirement'},e);
 const plan=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(plan.weeks[0].outflowCents,'80000');assert.equal(plan.weeks[1].outflowCents,'29500');
 }finally{await f.close();}
});

test('P9K attributes each evidenced equipment installment to the due week and prevents a second claim for it',async()=>{
 const f=await cashFixture();try{const h=await f.active(),d={reference:'Truck purchase',assetName:'Truck 18',installment:'Deposit',date:'2026-01-07',amountCents:'200000',evidence:(await forecastDocument(f)).pin,reason:'Signed equipment purchase'};
 const e=await f.saveCash('plan_capital_installment',d,h);assert.equal((await f.submit('plan_capital_installment',{...d,date:'2026-01-18'},e)).statusCode,409);
 await f.saveCash('plan_capital_installment',{...d,installment:'Final',date:'2026-02-02',amountCents:'500000'},e);
 const p=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(p.weeks[0].outflowCents,'200000');assert.equal(p.weeks[4].outflowCents,'500000');
 }finally{await f.close();}
});

test('P9L separates debt principal and interest and carries their precise combined cash payment once',async()=>{
 const f=await cashFixture();try{const h=await f.active(),d={reference:'Vehicle loan',installment:'Jan',date:'2026-01-21',principalCents:'100001',interestCents:'10099',evidence:(await forecastDocument(f)).pin,reason:'Lender schedule'};
 const e=await f.saveCash('plan_debt_service',d,h);assert.equal(e.result.totalCents,'110100');assert.equal((await f.submit('plan_debt_service',d,e)).statusCode,409);
 const p=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(p.weeks[2].outflowCents,'110100');assert.deepEqual(p.lines.map((l:any)=>l.category).sort(),['debt_interest','debt_principal']);
 }finally{await f.close();}
});

test('P9M distinguishes equity draws by owner and unique authorization from debt and operating expense',async()=>{
 const f=await cashFixture();try{const d={reference:'Jan draw',owner:'Business owner',date:'2026-01-29',amountCents:'11000',reason:'Owner approved distribution'};
 const h=await f.saveCash('plan_owner_distribution',d,await f.active());assert.equal((await f.submit('plan_owner_distribution',{...d,owner:'BUSINESS OWNER'},h)).statusCode,409);
 const plan=(await f.get(cashPath+'/'+h.planId)).json().plan;assert.equal(plan.lines[0].category,'owner_distribution');assert.equal(plan.weeks[3].outflowCents,'11000');
 }finally{await f.close();}
});

test('P9N locates the first weekly floor breach and recalculates its shortfall after new schedules',async()=>{
 const f=await cashFixture();try{let h=await f.active();
 const manual=(label:string,date:string,direction:string,amountCents:string)=>({label,date,direction,amountCents,confidence:'expected',reason:'Supported timing'});
 h=await f.saveCash('add_manual_cash',manual('Funding','2026-01-05','inflow','17500'),h);h=await f.saveCash('add_manual_cash',manual('Dip','2026-01-15','outflow','8000'),h);
 h=await f.saveCash('set_liquidity_floor',{floorCents:'10000',reason:'Minimum reserve'},h);assert.equal(h.result.firstBreach.week,2);assert.equal(h.result.firstBreach.shortfallCents,'500');
 h=await f.saveCash('add_manual_cash',manual('Extra receipt','2026-01-15','inflow','500'),h);
 assert.equal((await f.get(cashPath+'/'+h.planId)).json().plan.liquidity.firstBreach,null);
 }finally{await f.close();}
});

test('P9O forks a pinned plan into an independently editable scenario and preserves its parent after either changes',async()=>{
 const f=await cashFixture();try{const h=await f.active(),v={label:'Receipt',date:'2026-01-05',direction:'inflow',amountCents:'20000',confidence:'expected',reason:'Expected'},
 p=await f.saveCash('add_manual_cash',v,h),d={title:'Storm contingency',reason:'Separate calendar assumption'},fork=await f.saveCash('fork_cash_scenario',d,p);
 assert.notEqual(fork.planId,p.planId);assert.equal(fork.revision,1);assert.equal(fork.result.parent.sha256,p.sha256);
 await f.saveCash('add_manual_cash',{...v,label:'Another real receipt',amountCents:'5000'},p);
  const scenarioEdit=await f.saveCash('add_manual_cash',{...v,label:'Storm cost',direction:'outflow',amountCents:'3000'},fork);
 const inherited=(await f.get(cashPath+'/'+fork.planId)).json().plan.lines.find((l:any)=>l.label==='Receipt');
 const correction={...v,line:{id:inherited.id,revision:inherited.revision,sha256:inherited.sha256},amountCents:'19000',reason:'Scenario-only change'};
 await f.saveCash('revise_manual_cash',correction,scenarioEdit);
 assert.equal((await f.get(cashPath+'/'+p.planId)).json().plan.weeks[0].endingCents,'25000');
 const plan=(await f.get(cashPath+'/'+fork.planId)).json().plan;assert.equal(plan.weeks[0].endingCents,'16000');assert.equal(plan.parent.sha256,p.sha256);assert.equal(plan.scenario,true);
 }finally{await f.close();}
});

async function scenarioCase(f:Awaited<ReturnType<typeof cashFixture>>,direction:string='inflow'){
 let e=await f.active();e=await f.saveCash('add_manual_cash',{label:'Crew-linked roof',date:'2026-01-05',amountCents:'10000',direction,confidence:'expected',reason:'Crew day'},e);
 const fork=await f.saveCash('fork_cash_scenario',{title:'Weather model',reason:'Storm forecast'},e),line=(await f.get(cashPath+'/'+fork.planId)).json().plan.lines[0];
 return {base:e,fork,line:{id:line.id,revision:line.revision,sha256:line.sha256}};}
test('P9P moves crew-dependent cash by complete civil weeks in only the selected scenario',async()=>{
 const f=await cashFixture();try{const {base,fork,line}=await scenarioCase(f),d={line,weeks:2,reason:'Rain delays tear-off'};
 assert.equal((await f.submit('defer_crew_cash',d,base)).statusCode,409);assert.equal((await f.submit('defer_crew_cash',{...d,weeks:0},fork)).statusCode,400);
 await f.saveCash('defer_crew_cash',d,fork);const p=(await f.get(cashPath+'/'+fork.planId)).json().plan;assert.equal(p.weeks[0].inflowCents,'0');assert.equal(p.weeks[2].inflowCents,'10000');
 assert.equal((await f.get(cashPath+'/'+base.planId)).json().plan.weeks[0].inflowCents,'10000');
 }finally{await f.close();}
});

test('P9Q moves the supplier payment date and rounds the price adjustment once inside an isolated scenario',async()=>{
 const f=await cashFixture();try{const c=await scenarioCase(f,'outflow'),d={line:c.line,priceBps:125,termDays:7,reason:'Quotation and net terms sensitivity'};
 assert.equal((await f.submit('stress_supplier_cash',d,c.base)).statusCode,409);
 const e=await f.saveCash('stress_supplier_cash',d,c.fork);assert.equal(e.result.revisedCents,'10125');assert.equal(e.result.differenceCents,'125');
 const p=(await f.get(cashPath+'/'+e.planId)).json().plan;assert.equal(p.weeks[0].outflowCents,'0');assert.equal(p.weeks[1].outflowCents,'10125');
 }finally{await f.close();}
});

test('P9R excludes a mortgage-held portion from usable cash and restores it exactly once against matching endorsement evidence',async()=>{
 const f=await cashFixture();try{const inv=await forecastInvoice(f.db,'2026-01-05'),src=(await f.get(cashPath+'/sources?kind=invoice&jobId='+inv.jobId)).json().items[0];
 let h=await f.saveCash('plan_invoice_receipt',{invoice:src.pin,date:inv.day,confidence:'expected'},await f.active());
 const peek=async()=>(await f.get(cashPath+'/'+h.planId)).json().plan,pin=(l:any)=>({id:l.id,revision:l.revision,sha256:l.sha256});
 h=await f.saveCash('hold_mortgage_receipt',{line:pin((await peek()).lines[0]),heldCents:'30000',releaseDate:'2026-01-19',reason:'Await lender endorsement'},h);
 let plan=await peek();assert.equal(plan.weeks[2].endingCents,'24000');assert.equal(plan.weeks[2].scenarioEndingCents,'54000');
 const {label,...evidence}=(await f.get(cashPath+'/sources?kind=document&jobId='+inv.jobId)).json().items[0];
 const d={line:pin(plan.lines.find((l:any)=>l.hold)),date:'2026-01-21',evidence,reason:'Verified endorsement'};
 h=await f.saveCash('release_mortgage_receipt',d,h);assert.equal((await f.submit('release_mortgage_receipt',d,h)).statusCode,409);plan=await peek();assert.equal(plan.weeks[2].endingCents,'54000');
 }finally{await f.close();}
});

test('P9S attributes every confidence-band movement to the source line and reconciles the three ending cash outlooks',async()=>{
 const f=await cashFixture();try{let h=await f.active();for(const [confidence,direction,amountCents] of [['committed','inflow','10000'],['expected','outflow','4500'],['scenario','inflow','1250']]){
 h=await f.saveCash('add_manual_cash',{label:confidence,direction,amountCents,date:'2026-01-05',confidence,reason:'Recorded source'},h);}
 h=await f.saveCash('review_confidence_bridge',{reason:'Trace by confidence'},h);const w=h.result.weeks[0];assert.deepEqual([w.committedEndingCents,w.expectedEndingCents,w.scenarioEndingCents],['10000','5500','6750']);assert.equal(w.lines.length,3);
 const p=(await f.get(cashPath+'/'+h.planId)).json().plan;assert.deepEqual(p.confidenceBridge.weeks,h.result.weeks);
 }finally{await f.close();}
});

test('P9T requires independent review of an unchanged 13-week forecast and retains its precise baseline',async()=>{
  const f=await cashFixture();try{
    const {cashCloseSeed}=await import('./helpers/fixture-cash-close.js');
    const {outlay}=await cashCloseSeed(f);
    const note={label:'Approved business forecast',reason:'Checked operating expectations.'};
    const active=await f.saveCash('set_liquidity_floor',{floorCents:'70000',reason:'Retain working cash.'},outlay);
    const bridged=await f.saveCash('review_confidence_bridge',{reason:'Checked committed and conditional forecasts.'},active);
    const prepared=await f.saveCash('prepare_forecast_snapshot',note,bridged);
    assert.equal(prepared.result.facts.weeks.length,13);assert.equal(prepared.result.projectionSha256,proposalHash(prepared.result.facts));
    assert.equal(prepared.result.facts.liquidity.floorCents,'70000');assert.equal(prepared.result.facts.weeks[0].endingCents,'120000');
    assert.equal(prepared.result.facts.confidenceBridge.weeks[0].committedEndingCents,'60000');
    assert.equal(prepared.result.facts.confidenceBridge.weeks[0].expectedEndingCents,'120000');
    const pin=(v:any)=>({id:v.planId,revision:v.revision,sha256:v.sha256}),approval={snapshot:pin(prepared),reason:'Controller independently compared the thirteen weeks.'};
    assert.equal((await f.submit('approve_forecast_snapshot',approval,prepared)).statusCode,409);
    assert.equal((await f.submit('approve_forecast_snapshot',{...approval,snapshot:{...pin(prepared),sha256:'a'.repeat(64)}},prepared,'reviewer')).statusCode,409);
    const approved=await f.saveCash('approve_forecast_snapshot',approval,prepared,'reviewer');
    assert.equal(approved.result.projectionSha256,prepared.result.projectionSha256);
    assert.equal((await f.submit('approve_forecast_snapshot',approval,approved,'reviewer')).statusCode,409);
    const next=await f.saveCash('prepare_forecast_snapshot',{...note,label:'Later baseline'},approved);
    const policy=await f.saveCash('set_liquidity_floor',{floorCents:'130000',reason:'Changed the required reserve.'},next);
    assert.equal((await f.submit('approve_forecast_snapshot',{...approval,snapshot:pin(next)},policy,'reviewer')).statusCode,409);
    const detail=(await f.get(cashPath+'/'+next.planId)).json();
    assert.deepEqual(detail.history[prepared.revision-1].result.facts,prepared.result.facts);
    assert.equal(detail.plan.liquidity.floorCents,'130000');assert.equal(detail.history[prepared.revision-1].result.facts.liquidity.floorCents,'70000');
  }finally{await f.close();}
});

test('P9U verifies genuine weekly statement and accepted bank figures, enforces independent review and retains corrected editions',async()=>{
  const {cashCloseSeed}=await import('./helpers/fixture-cash-close.js');
  const {cashBankWeek,cashDocumentActual}=await import('./helpers/fixture-cash-actual.js');
  const {cashPin}=await import('./helpers/cash-planning-fixture.js');
  const f=await cashFixture();try{
    const seed=await cashCloseSeed(f),bank=await cashBankWeek(f);
    const body={weekStart:'2026-01-05',sourceKind:'accepted_bank_review',bankReview:bank.bankReview,reason:'Compared the actual accepted bank statement.'};
    const picker=await f.get(cashPath+'/bank-review-sources?limit=1&weekStart=2026-01-05');
    assert.equal(picker.statusCode,200,picker.body);assert.equal(picker.json().items[0].sha256,bank.bankReview.sha256);
    assert.equal((await f.get(cashPath+'/bank-review-sources','counter')).statusCode,403);
    assert.equal((await f.submit('record_weekly_actual',{...body,weekStart:'2026-01-12'},seed.outlay)).statusCode,409);
    assert.equal((await f.submit('record_weekly_actual',{...body,openingCents:'1'},seed.outlay)).statusCode,400);
    const obs=await f.saveCash('record_weekly_actual',body,seed.outlay);
    assert.deepEqual(obs.result.amounts,{openingCents:'100000',inflowCents:'55000',outflowCents:'37500',closingCents:'117500'});
    assert.equal((await f.submit('record_weekly_actual',body,obs)).statusCode,409);
    const review={observation:cashPin(obs),reason:'Verified source and account.'};
    assert.equal((await f.submit('approve_weekly_actual',review,obs)).statusCode,409);
    const accepted=await f.saveCash('approve_weekly_actual',review,obs,'reviewer');
    assert.equal((await f.submit('record_weekly_actual',{...body,supersedes:cashPin(accepted)},accepted)).statusCode,409);
    const replacement=await cashDocumentActual(f,accepted,seed.revisedStatement,accepted);
    assert.equal(replacement.actual.result.amounts.closingCents,'118000');
    assert.equal((await f.submit('record_weekly_actual',{...replacement.values,supersedes:cashPin(replacement.actual),closingCents:'118001'},replacement.actual)).statusCode,400);
    const detail=(await f.get(cashPath+'/'+accepted.planId)).json();
    assert.equal(detail.history[accepted.revision-1].result.amounts.closingCents,'117500');
  }finally{await f.close();}
});

test('P9V compares the approved forecast with the independently observed week in exact signed cents',async()=>{
  const {cashCloseSeed,approveCashSnapshot}=await import('./helpers/fixture-cash-close.js');
  const {cashDocumentActual}=await import('./helpers/fixture-cash-actual.js');
  const {cashPin}=await import('./helpers/cash-planning-fixture.js');
  const f=await cashFixture();try{
    const seed=await cashCloseSeed(f),{snapshot}=await approveCashSnapshot(f,seed.outlay);
    const {actual}=await cashDocumentActual(f,snapshot,seed.statement);
    const body={snapshot:cashPin(snapshot),actual:cashPin(actual),reason:'Receipts were lower, partly offset by lower payments.'};
    const e=await f.saveCash('backtest_forecast_week',body,actual);
    assert.deepEqual(e.result.variance,{openingCents:'0',inflowCents:'-5000',outflowCents:'-2500',endingCents:'-2500'});
    assert.deepEqual(e.result.originalStatement,seed.statement);
    assert.equal(e.result.baselineTiming,'retrospective');
    assert.equal((await f.submit('backtest_forecast_week',body,e)).statusCode,409);
    const corrected=await cashDocumentActual(f,e,seed.revisedStatement,actual);
    const later=await f.saveCash('backtest_forecast_week',{...body,actual:cashPin(corrected.actual)},corrected.actual);
    assert.equal(later.result.variance.endingCents,'-2000');
    const detail=(await f.get(cashPath+'/'+later.planId)).json();
    assert.equal(detail.history[e.revision-1].result.variance.endingCents,'-2500');
  }finally{await f.close();}
});

test('P9W rolls cash from a verified close, carries evidenced unpaid portions once and excludes unconfirmed elapsed settlements',async()=>{
  const {cashCloseSeed}=await import('./helpers/fixture-cash-close.js');
  const {cashDocumentActual}=await import('./helpers/fixture-cash-actual.js');
  const {cashPin}=await import('./helpers/cash-planning-fixture.js');
  const f=await cashFixture();try{
    const seed=await cashCloseSeed(f),future=await f.saveCash('add_manual_cash',{label:'Future inbound',direction:'inflow',date:'2026-01-14',
      amountCents:'3000',confidence:'committed',reason:'Future expected payment.'},seed.outlay);
    const {actual}=await cashDocumentActual(f,future,seed.statement);
    const plan=(await f.get(cashPath+'/'+actual.planId)).json().plan,unpaid=plan.lines.find((l:any)=>l.label==='Supplier payment');
    const carry={actual:cashPin(actual),line:{id:unpaid.id,revision:unpaid.revision,sha256:unpaid.sha256},remainingCents:'15000',followUpOn:'2026-01-13',
      statement:seed.unpaidEvidence,reason:'This specific supplier balance remains unpaid.'};
    assert.equal((await f.submit('declare_roll_outstanding',{...carry,remainingCents:'40001'},actual)).statusCode,400);
    const declaration=await f.saveCash('declare_roll_outstanding',carry,actual);
    const data={actual:cashPin(actual),title:'Next thirteen weeks',reason:'Start from the observed closing cash.'};
    const rolled=await f.saveCash('roll_forecast_week',data,declaration);
    assert.notEqual(rolled.planId,actual.planId);assert.equal(rolled.revision,1);
    const current=(await f.get(cashPath+'/'+rolled.planId)).json().plan;
    assert.equal(current.startOn,'2026-01-12');assert.equal(current.weeks.length,13);assert.equal(current.openingCents,'117500');
    assert.deepEqual([current.weeks[0].inflowCents,current.weeks[0].outflowCents,current.weeks[0].endingCents],['3000','15000','105500']);
    assert.equal(current.lines.length,2);assert.ok(current.lines.every((l:any)=>l.sha256&&l.revision>0));
    assert.equal(rolled.result.unconfirmedElapsed[0].label,'Customer receipt');
    assert.equal(rolled.result.outstandingCarried.length,1);assert.equal(rolled.result.futureCarried.length,1);
    assert.deepEqual(rolled.result.openingEvidence.source,seed.statement);
    assert.equal((await f.submit('roll_forecast_week',data,declaration)).statusCode,409);
    assert.equal((await f.get(cashPath+'/'+actual.planId)).json().plan.startOn,'2026-01-05');
  }finally{await f.close();}
});

test('P9X finds changed native invoice editions and dated exceptions while preserving the forecast basis and the original review',async()=>{
  const {forecastInvoice}=await import('./helpers/fixture-cash-invoice.js');
  const {billingCommand}=await import('../src/billing/service.js');
  const {datedIssues}=await import('../src/cash-forecasts/p9x.js');
  assert.deepEqual(datedIssues('2026-03-12','2026-03-01','2026-03-15',14).map(i=>i.code),['past_due','stale_input']);
  assert.deepEqual(datedIssues('2026-03-15','2026-03-02','2026-03-15',14),[]);
  const f=await cashFixture();try{
    const active=await f.active(),source=await forecastInvoice(f.db,'2026-01-06'),options=await f.get(cashPath+'/sources?kind=invoice&jobId='+source.jobId);
    const invoice=options.json().items[0].pin;
    const planned=await f.saveCash('plan_invoice_receipt',{invoice,date:'2026-01-08',confidence:'expected'},active);
    const uploaded=(await uploadDocument(f.db.pool,f.admin,{jobId:source.jobId,key:randomUUID(),filename:'payroll-proof.csv',mediaType:'text/csv',
      bytes:Buffer.from('employee,pay\nsynthetic,200\n')},{scanner:receiptScanner})).result;
    const proof={jobId:source.jobId,documentId:uploaded.document.id,versionId:uploaded.version.id,sha256:uploaded.version.sha256};
    const payroll=await f.saveCash('schedule_payroll',{reference:'Crew January',periodStart:'2026-01-01',periodEnd:'2026-01-05',payDate:'2026-01-09',
      netPayCents:'20000',withholdingCents:'3000',employerTaxCents:'2000',evidence:proof,reason:'Compared crew payroll statement.'},planned);
    const data={asOfOn:'2026-01-15',staleDays:14,reason:'Checked original dated expectations and the current native invoice.'};
    assert.equal((await f.submit('review_forecast_exceptions',{...data,staleDays:0},payroll)).statusCode,400);
    const first=await f.saveCash('review_forecast_exceptions',data,payroll);
    assert.ok(first.result.rows.every((r:any)=>r.issues.length===1&&r.issues[0].code==='past_due'));
    const vendor=source.f;
    await billingCommand(f.db.pool,vendor.writer,'revise',{reason:'Later approved billing correction.'},randomUUID(),source.invoice.id,3);
    await billingCommand(f.db.pool,vendor.writer,'update',{data:vendor.invoiceData(source.basis,'INV-BILLING-1','60000','4800')},randomUUID(),source.invoice.id,4);
    await vendor.acceptBilling(source.invoice.id,5,'accepted-later');
    const doc=(await uploadDocument(f.db.pool,f.admin,{jobId:source.jobId,key:randomUUID(),documentId:proof.documentId,expectedRevision:1,
      filename:'payroll-proof-v2.csv',mediaType:'text/csv',bytes:Buffer.from('employee,pay\nsynthetic,205\n')},{scanner:receiptScanner})).result;
    const reviewed=await f.saveCash('review_forecast_exceptions',data,first),change=reviewed.result.rows[0].issues.find((i:any)=>i.code==='source_changed');
    assert.deepEqual(change.original,invoice);assert.notEqual(change.current.versionId,invoice.versionId);
    const documentChange=reviewed.result.rows[1].issues.find((i:any)=>i.code==='statement_changed');
    assert.deepEqual(documentChange.original,proof);assert.equal(documentChange.current.versionId,doc.version.id);
    const detail=(await f.get(cashPath+'/'+reviewed.planId)).json();
    assert.equal(detail.plan.lines[0].amountCents,'54000');assert.equal(detail.history[first.revision-1].result.rows[0].issues.length,1);
  }finally{await f.close();}
});

test('P9Y exports the exact approved 13 weeks with spreadsheet-safe labels, verified digests and current export scope',async()=>{
  const {cashCloseSeed,approveCashSnapshot}=await import('./helpers/fixture-cash-close.js');
  const {cashPin}=await import('./helpers/cash-planning-fixture.js');
  const {createHash}=await import('node:crypto');
  const f=await cashFixture();try{
    const seed=await cashCloseSeed(f,'=2+2,"Texas"'),{snapshot}=await approveCashSnapshot(f,seed.outlay);
    const body={snapshot:cashPin(snapshot),reason:'Export the approved forecast.'};
    assert.equal((await f.submit('request_forecast_export',body,snapshot,'counter')).statusCode,403);
    const e=await f.saveCash('request_forecast_export',body,snapshot);
    const path=cashPath+'/'+e.planId+'/exports/'+e.revision+'.csv?sha256=',response=await f.get(path+e.sha256);
    assert.equal(response.statusCode,200,response.body);
    assert.match(String(response.headers['content-type']),/^text\/csv/);assert.equal(response.headers['cache-control'],'no-store');
    assert.equal(createHash('sha256').update(response.rawPayload).digest('hex'),e.result.csvSha256);
    const rows=response.body.trimEnd().split('\r\n');assert.equal(rows.length,14);assert.match(rows[1]!,/^"'=2\+2,""Texas""",USD,1,/);
    assert.ok(rows[1]!.includes(',100000,60000,40000,120000,'));assert.match(rows[13]!,/2026-03-30,2026-04-05/);
    assert.equal((await f.get(path+'f'.repeat(64))).statusCode,409);
    await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'finance:export') WHERE id=$1",[f.admin.subject]));
    assert.equal((await f.get(cashPath+'/'+e.planId)).statusCode,200);
    assert.equal((await f.get(path+e.sha256)).statusCode,403);assert.equal((await f.submit('request_forecast_export',body,e)).statusCode,403);
  }finally{await f.close();}
});

test('P9Z independently reviews forecast evidence and reproduces the exact original packet after accepted weekly cash corrections',async()=>{
  const {cashCloseSeed,approveCashSnapshot}=await import('./helpers/fixture-cash-close.js');
  const {cashDocumentActual}=await import('./helpers/fixture-cash-actual.js');
  const {cashPin}=await import('./helpers/cash-planning-fixture.js');
  const f=await cashFixture();try{
    const seed=await cashCloseSeed(f),{snapshot}=await approveCashSnapshot(f,seed.outlay);
    const {actual}=await cashDocumentActual(f,snapshot,seed.statement);
    const basis={snapshot:cashPin(snapshot),reason:'Reconcile all thirteen weeks to the available bank observations.'};
    const proposed=await f.saveCash('prepare_forecast_reconciliation',basis,actual),packet=proposed.result.packet;
    assert.deepEqual(packet.counts,{weeks:13,observed:1,missing:12,differences:1});
    assert.equal(packet.dueMissingCount,12);assert.equal(packet.futureCount,0);
    assert.equal(packet.rows[0].variance.endingCents,'-2500');
    assert.equal(packet.rows[1].actual,null);assert.equal(packet.rows[1].variance,null);
    assert.deepEqual(packet.sources.at(-1).source,seed.statement);
    const review={packet:cashPin(proposed),decision:'acknowledge_differences',reason:'One short week and twelve unobserved weeks were reviewed.'};
    assert.equal((await f.submit('review_forecast_reconciliation',review,proposed)).statusCode,409);
    assert.equal((await f.submit('review_forecast_reconciliation',{...review,decision:'confirm_matched'},proposed,'reviewer')).statusCode,409);
    const accepted=await f.saveCash('review_forecast_reconciliation',review,proposed,'reviewer');
    const path=cashPath+'/'+accepted.planId+'/reconciliation/'+accepted.revision+'?sha256=';
    const original=await f.get(path+accepted.sha256);
    assert.equal(original.statusCode,200,original.body);assert.equal(original.json().verified,true);
    assert.equal(original.headers['cache-control'],'no-store');
    assert.equal((await f.get(path+'a'.repeat(64))).statusCode,409);
    const nextPending=await f.saveCash('prepare_forecast_reconciliation',basis,accepted);
    const correction=await cashDocumentActual(f,nextPending,seed.revisedStatement,actual);
    assert.equal((await f.submit('review_forecast_reconciliation',{...review,packet:cashPin(nextPending)},correction.actual,'reviewer')).statusCode,409);
    const current=await f.saveCash('prepare_forecast_reconciliation',basis,correction.actual);
    assert.notEqual(current.result.packet.packetSha256,packet.packetSha256);assert.equal(current.result.packet.rows[0].variance.endingCents,'-2000');
    assert.deepEqual((await f.get(path+accepted.sha256)).json(),original.json());
    const {txDay,plus}=await import('../src/cash-forecasts/model.js');
    const {completedCashWeek}=await import('../src/cash-forecasts/weekly-actual.js');
    assert.equal(completedCashWeek('2026-01-11','2026-01-11'),false);assert.equal(completedCashWeek('2026-01-11','2026-01-12'),true);
    const today=txDay(),startOn=plus(today,-((new Date(today+'T00:00:00Z').getUTCDay()+6)%7));
    const fresh=await f.saveCash('propose_opening',{...openingData,title:'Current forecast awaiting observations',startOn,observedOn:plus(startOn,-1)});
    const open=await f.saveCash('approve_opening',{reason:'Independently checked the opening declaration.'},fresh,'reviewer');
    const baseline=await approveCashSnapshot(f,open);
    const upcoming=await f.saveCash('prepare_forecast_reconciliation',{...basis,snapshot:cashPin(baseline.snapshot)},baseline.snapshot);
    assert.equal(upcoming.result.packet.asOfOn,today);assert.equal(upcoming.result.packet.futureCount,13);
    assert.equal(upcoming.result.packet.dueMissingCount,0);assert.equal(upcoming.result.packet.disposition,'awaiting_observations');
    assert.ok(upcoming.result.packet.rows.every((r:any)=>r.status==='not_yet_due'));
    const decision={...review,packet:cashPin(upcoming),decision:'confirm_matched'};
    assert.equal((await f.submit('review_forecast_reconciliation',decision,upcoming,'reviewer')).statusCode,409);
    await f.saveCash('review_forecast_reconciliation',{...decision,decision:'acknowledge_pending'},upcoming,'reviewer');
    await withScope(f.db.owner,f.admin,c=>c.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'documents:read') WHERE id=$1",[f.admin.subject]));
    assert.equal((await f.get(path+accepted.sha256)).statusCode,403);
  }finally{await f.close();}
  const {verifyCashLineageCase}=await import('./helpers/fixture-cash-lineage.js');
  await verifyCashLineageCase();
});
