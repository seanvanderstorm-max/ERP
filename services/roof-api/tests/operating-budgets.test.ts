import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {budgetFixture,budgetPath,budgetPin} from './helpers/fixture-budget.js';
import type {V} from '../src/operating-budgets/model.js';
test('P9BA creates an isolated twelve-month USD budget, replays the identical request and validates the fiscal month',async()=>{
  const f=await budgetFixture();try{
    const data={title:'Texas budget from scratch',startMonth:'2023-03',reason:'Fiscal year begins in March.'},key=randomUUID();
    const r=await f.postBudget('create_budget',data,null,'admin',key);assert.equal(r.statusCode,201,r.body);
    const e=r.json().event,book=(await f.get(budgetPath+'/'+e.workbookId)).json().workbook;
    assert.equal(book.months.length,12);assert.deepEqual([book.periodStart,book.periodEnd,book.currency,book.state],['2023-03-01','2024-02-29','USD','draft']);
    assert.equal((await f.postBudget('create_budget',data,null,'admin',key)).statusCode,200);
    assert.equal((await f.postBudget('create_budget',{...data,title:'Changed'},null,'admin',key)).statusCode,409);
    assert.equal((await f.get(budgetPath+'/'+e.workbookId,'source')).statusCode,404);
    assert.equal((await f.get(budgetPath,'counter')).statusCode,403);
    assert.equal((await f.postBudget('create_budget',{...data,startMonth:'2026-13'})).statusCode,400);
    assert.equal((await f.get(budgetPath+'?search=FROM%20scratch')).json().items[0].id,e.workbookId);
  }finally{await f.close();}
});

import {seedBudgetCase,seedBudgetThrough} from './helpers/fixture-budget-path.js';
const budgetOps=(f:Awaited<ReturnType<typeof budgetFixture>>)=>({branchId:f.admin.branchIds[0]!,save:f.saveBudget});
test('P9BB registers an active entity branch and prevents both duplicate and foreign registrations',async()=>{
  const f=await budgetFixture();try{
    const before=await seedBudgetCase('P9BB',budgetOps(f));
    const e=await f.saveBudget('register_branch',before.sample,before.head);
    assert.equal(e.result.branch.id,f.admin.branchIds[0]);assert.ok(e.result.branch.label);
    assert.equal((await f.postBudget('register_branch',before.sample,e)).statusCode,409);
    assert.equal((await f.postBudget('register_branch',{...before.sample,branchId:f.source.branchIds[0]},e)).statusCode,400);
  }finally{await f.close();}
});

type BudgetTestContext={f:Awaited<ReturnType<typeof budgetFixture>>;action:string;events:Record<string,V>;head:V|null;e:V;sample:V;actor:string};
async function checkBudgetPhase(phase:string,action:string,check:(ctx:BudgetTestContext)=>Promise<void>){
  const f=await budgetFixture();try{
    const {head,events,sample,actor}=await seedBudgetCase(phase,budgetOps(f));
    const e=await f.saveBudget(action,sample,head,actor);await check({f,action,events,head,e,sample,actor});
    const detail=(await f.get(budgetPath+'/'+e.workbookId)).json();
    assert.equal(detail.history[e.revision-1].sha256,e.sha256);assert.equal(detail.history.length,detail.latest.revision);
  }finally{await f.close();}
}
test('P9BC defines department codes case-insensitively and keeps duplicates out',()=>checkBudgetPhase('P9BC','define_department',async({f,action,e,sample,events})=>{
  assert.equal(e.result.department.code,'SERVICE');assert.equal((await f.postBudget(action,{...sample,code:'service'},e)).statusCode,409);
}));

test('P9BD validates account classification and retains the controller account identity',()=>checkBudgetPhase('P9BD','define_account',async({f,action,e,sample,events})=>{
  assert.equal(e.result.account.classification,'income');assert.equal((await f.postBudget(action,{...sample,code:'X',classification:'unknown'},e)).statusCode,400);
}));

test('P9BE balances indivisible annual cents over twelve months without duplicating the department or entity',()=>checkBudgetPhase('P9BE','enter_annual_line',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.line.monthlyCents,['10001',...Array(11).fill('10000')]);assert.equal(e.result.line.annualCents,'120001');assert.equal((await f.postBudget(action,{...sample,line:'INVALID',department:'MISSING'},e)).statusCode,400);
}));

test('P9BE retrieves and extends a persisted budget beyond two thousand lines without storing the other lines in each edition',async()=>{
  const {withScope}=await import('../src/db/scope.js'),{proposalHash}=await import('../src/proposals/presentation.js');
  const f=await budgetFixture();try{
    const {head,sample}=await seedBudgetCase('P9BE',budgetOps(f));
    const first=await f.saveBudget('enter_annual_line',sample,head);let prior=first;
    await withScope(f.pool,f.admin,async c=>{
      const rows=[];
      for(let index=0;index<2001;index++){
        const lineCode='ROOF-'+index,id=randomUUID(),data={...first.data,line:lineCode};
        const command={action:'enter_annual_line',workbook:budgetPin(prior),data};
        const {sha256:_hash,...template}=first;
        const event={...template,id,revision:prior.revision+1,priorSha256:prior.sha256,data,result:{line:{...first.result.line,code:lineCode}}};
        const sha256=proposalHash(event);
        rows.push({id,revision:event.revision,previous:prior.sha256,event,sha256,key:randomUUID(),command,request:proposalHash(command)});
        prior={...event,sha256};
      }
      await c.query(`INSERT INTO roof_ops.operating_budget_event
        (tenant_id,entity_id,workbook_id,id,revision,actor,action,previous_revision,previous_sha256,event,event_sha256,request_key,command,request_sha256)
        SELECT $1,$2,$3,r.id,r.revision,$4,'enter_annual_line',r.revision-1,r.previous,r.event,r.sha256,r.key,r.command,r.request
        FROM jsonb_to_recordset($5) AS r(id uuid,revision integer,previous text,event jsonb,sha256 text,key text,command jsonb,request text)
        ORDER BY r.revision`,[f.admin.tenantId,f.admin.entityId,first.workbookId,f.admin.subject,JSON.stringify(rows)]);
    });
    const detail=await f.get(budgetPath+'/'+first.workbookId);assert.equal(detail.statusCode,200);
    assert.equal(detail.json().workbook.lines.length,2002);
    assert.equal(detail.json().workbook.lines.at(-1).code,'ROOF-2000');
    const next=await f.saveBudget('enter_annual_line',{...sample,line:'LAST'},prior);
    assert.deepEqual(Object.keys(next.result),['line']);
    assert.equal((await f.get(budgetPath+'/'+first.workbookId)).json().workbook.lines.length,2003);
  }finally{await f.close();}
});

test('P9BF preserves all seasonal weights and rejects a profile which cannot tie to 100 percent',()=>checkBudgetPhase('P9BF','define_seasonality',async({f,action,e,sample,events})=>{
  assert.equal(e.result.profile.weights.reduce((a:number,b:number)=>a+b,0),10000);assert.equal((await f.postBudget(action,{...sample,code:'BAD',weights:Array(12).fill(800)},e)).statusCode,400);
}));

test('P9BG distributes exact annual cents over the approved profile with stable largest remainder rounding',()=>checkBudgetPhase('P9BG','spread_seasonal_line',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.monthlyCents[0],'24001');assert.equal(e.result.line.monthlyCents[1],'12000');assert.equal(e.result.line.annualCents,'120001');assert.equal((await f.postBudget(action,{...sample,profile:'UNKNOWN'},e)).statusCode,400);
}));

test('P9BH changes exactly one month and retains the earlier seasonal distribution',()=>checkBudgetPhase('P9BH','override_month',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.monthlyCents[2],'10000');assert.equal(e.result.line.annualCents,'121601');assert.equal(events.P9BG!.result.line.monthlyCents[2],'8400');assert.equal((await f.postBudget(action,{...sample,month:'2027-01'},e)).statusCode,400);
}));

test('P9BI multiplies ten roofing jobs by the quoted price in each active month',()=>checkBudgetPhase('P9BI','plan_revenue_units',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.monthlyCents[0],'100000');assert.equal(e.result.line.annualCents,'1200000');assert.equal((await f.postBudget(action,{...sample,line:'BAD',fromMonth:'2026-11',throughMonth:'2026-02'},e)).statusCode,400);
}));
test('P9BI prices fractional roof squares at exact monthly cents and supports zero and large whole quantities',async()=>{
  const f=await budgetFixture();try{
    const {head,sample}=await seedBudgetCase('P9BI',budgetOps(f));
    let e=await f.saveBudget('plan_revenue_units',{...sample,units:'2.375',unitPriceCents:'1999'},head);
    assert.equal(e.result.line.monthlyUnits[0],'2.375');assert.equal(e.result.line.monthlyCents[0],'4748');
    e=await f.saveBudget('plan_revenue_units',{...sample,line:'ZERO',units:'0.000'},e);
    assert.equal(e.result.line.annualCents,'0');
    e=await f.saveBudget('plan_revenue_units',{...sample,line:'LARGE',units:1000000,unitPriceCents:'9999999999999999'},e);
    assert.equal(e.result.line.monthlyCents[0],String(1000000n*9999999999999999n));
    for(const units of ['0.0001','1000000.001','1e2','-1']){
      assert.equal((await f.postBudget('plan_revenue_units',{...sample,line:'INVALID',units},e)).statusCode,400);
    }
  }finally{await f.close();}
});

test('P9BJ calculates shingle costs from the source volume and inherits its dimensions',()=>checkBudgetPhase('P9BJ','plan_direct_cost',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.annualCents,'720000');assert.equal(e.result.line.branch,events.P9BI!.result.line.branch);assert.equal((await f.postBudget(action,{...sample,line:'BAD',lineRef:'MAINT'},e)).statusCode,409);
}));
test('P9BJ extends the original fractional quantities independently for material costs',async()=>{
  const f=await budgetFixture();try{
    const {head,sample,events}=await seedBudgetCase('P9BJ',budgetOps(f));
    const sales=await f.saveBudget('plan_revenue_units',{...events.P9BI!.data,line:'FRACTIONAL',units:'2.375',unitPriceCents:'1999'},head);
    const cost=await f.saveBudget('plan_direct_cost',{...sample,lineRef:'FRACTIONAL',unitCostCents:'1199'},sales);
    assert.equal(sales.result.line.monthlyCents[0],'4748');assert.equal(cost.result.line.monthlyCents[0],'2848');
  }finally{await f.close();}
});

test('P9BK plans role-level staffing spend for an exact range of months',()=>checkBudgetPhase('P9BK','plan_headcount',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.annualCents,'7200000');assert.equal(e.result.line.monthlyHeadcount[3],'2');const one=await f.saveBudget(action,{...sample,line:'ONE',fromMonth:'2026-02',throughMonth:'2026-02'},e);assert.equal(one.result.line.annualCents,'600000');assert.equal(one.result.line.monthlyCents[2],'0');
}));

test('P9BL calculates an employer burden from the linked monthly staffing cost',()=>checkBudgetPhase('P9BL','plan_labor_burden',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.monthlyCents[0],'75000');assert.equal(e.result.line.annualCents,'900000');assert.equal((await f.postBudget(action,{...sample,line:'BAD',rateBps:10001},e)).statusCode,400);
}));

test('P9BM keeps a recurring shop expense within its active fiscal month range',()=>checkBudgetPhase('P9BM','plan_recurring_overhead',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.annualCents,'300000');const one=await f.saveBudget(action,{...sample,line:'RENT2',fromMonth:'2026-09',throughMonth:'2026-09'},e);assert.equal(one.result.line.monthlyCents[8],'25000');assert.equal(one.result.line.annualCents,'25000');
}));

test('P9BN recognizes a planned capital outlay once in the chosen purchase month',()=>checkBudgetPhase('P9BN','plan_capex',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.monthlyCents[2],'1200000');assert.equal(e.result.line.monthlyCents[3],'0');assert.equal(e.result.line.annualCents,'1200000');assert.equal((await f.postBudget(action,{...sample,line:'BAD',account:'4000'},e)).statusCode,400);
}));

test('P9BO starts expense recognition at the in-service month and prevents a second charge for the same asset',()=>checkBudgetPhase('P9BO','plan_depreciation',async({f,action,e,sample,events})=>{
  assert.equal(e.result.line.annualCents,'1000000');assert.equal(e.result.line.monthlyCents[1],'0');assert.equal(e.result.line.monthlyCents[2],'100000');assert.equal((await f.postBudget(action,{...sample,line:'BAD'},e)).statusCode,409);assert.equal((await f.postBudget(action,{...sample,line:'BAD',fromMonth:'2026-02'},e)).statusCode,400);
}));
test('P9BO separates residual value and leaves the next-year depreciation installment outside the fiscal plan',async()=>{
  const f=await budgetFixture();try{
    const {head,sample,events}=await seedBudgetCase('P9BO',budgetOps(f));
    const asset=await f.saveBudget('plan_capex',{...events.P9BN!.data,line:'SMALL-LIFT',month:'2026-10',amountCents:'111'},head);
    const charge=await f.saveBudget('plan_depreciation',{...sample,line:'SMALL-DEP',lineRef:'SMALL-LIFT',fromMonth:'2026-11',lifeMonths:3,salvageCents:'11'},asset);
    assert.deepEqual(charge.result.line.monthlyCents.slice(-3),['0','34','33']);
    assert.equal(charge.result.line.annualCents,'67');
  }finally{await f.close();}
});

test('P9BP designates a single shared source line and prevents duplicate expense pools',()=>checkBudgetPhase('P9BP','define_overhead_pool',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.pool,{line:'SHOP',allocations:[]});assert.equal((await f.postBudget(action,sample,e)).statusCode,409);assert.equal((await f.postBudget(action,{...sample,lineRef:'NEW'},e)).statusCode,409);
}));

test('P9BQ ties allocated shop cost to its source and rejects incomplete or duplicated dimensions',()=>checkBudgetPhase('P9BQ','allocate_overhead',async({f,action,e,sample,events})=>{
  const p=e.result.pool.allocations;assert.equal(p.find((r:V)=>r.department==='SERVICE').monthlyCents[0],'15000');assert.equal(p.find((r:V)=>r.department==='INSTALL').monthlyCents[0],'10000');assert.equal((await f.postBudget(action,{...sample,allocations:[sample.allocations[0]]},e)).statusCode,400);assert.equal((await f.postBudget(action,{...sample,allocations:[sample.allocations[0],sample.allocations[0]]},e)).statusCode,400);
}));
test('P9BQ allocates a shared penny once with a stable order for equal remainders',async()=>{
  const f=await budgetFixture();try{
    const {head,sample,events}=await seedBudgetCase('P9BQ',budgetOps(f));
    let e=await f.saveBudget('plan_recurring_overhead',{...events.P9BM!.data,line:'PENNY',amountCents:'1'},head);
    e=await f.saveBudget('define_overhead_pool',{lineRef:'PENNY',reason:'Check exact rounding.'},e);
    const allocations=sample.allocations.map((row:V)=>({...row,weightBps:5000}));
    const one=await f.saveBudget('allocate_overhead',{...sample,lineRef:'PENNY',allocations},e);
    const two=await f.saveBudget('allocate_overhead',{...sample,lineRef:'PENNY',allocations:[...allocations].reverse()},one);
    assert.deepEqual(two.result.pool,one.result.pool);
    assert.equal(two.result.pool.allocations[0].department,'INSTALL');
    assert.deepEqual(two.result.pool.allocations.map((p:V)=>p.monthlyCents[0]),['1','0']);
  }finally{await f.close();}
});

test('P9BR ties monthly account and branch totals, separates capex, and counts shared overhead once',()=>checkBudgetPhase('P9BR','calculate_budget',async({e})=>{
  const report=e.result.report;
  assert.equal(report.totals.incomeCents,'1321601');assert.equal(report.totals.expenseCents,'9400000');
  assert.equal(report.totals.capexCents,'1200000');assert.equal(report.totals.netIncomeCents,'-8798399');
  const march=report.months[2];assert.equal(march.netIncomeCents,'-750000');
  assert.equal(march.rows.filter((r:V)=>r.code==='6200').reduce((n:number,r:V)=>n+Number(r.amountCents),0),125000);
  assert.equal(report.totals.grossProfitCents,'601601');assert.equal(report.totals.grossMarginBps,String(Math.round(601601*10000/1321601)));
  const simpleAverage=Math.round(report.months.reduce((n:number,m:V)=>n+Number(m.grossMarginBps),0)/12);
  assert.notEqual(report.totals.grossMarginBps,String(simpleAverage));
}));

test('P9BS freezes the exact calculation and prevents draft edits or submitting a stale total',()=>checkBudgetPhase('P9BS','submit_budget',async({f,action,e,sample,events})=>{
  assert.equal(e.result.set.state,'submitted');assert.deepEqual(e.data.report,budgetPin(events.P9BR!));assert.equal((await f.postBudget('override_month',{lineRef:'MAINT',month:'2026-03',amountCents:'2',reason:'Late edit'},e)).statusCode,409);
}));

test('P9BT separates submitter and reviewer, supports a documented return, and retains the exact approved basis',()=>checkBudgetPhase('P9BT','approve_budget',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.set.approvedBaseline.report,budgetPin(events.P9BR!));assert.equal(e.actor,f.reviewer.subject);const other=await seedBudgetThrough('P9BS',budgetOps(f));const submission=budgetPin(other.head!);assert.equal((await f.postBudget(action,{submission,reason:'Self approval'},other.head)).statusCode,409);const returned=await f.saveBudget('return_budget',{submission,reason:'Correct branch assumption'},other.head,'reviewer');assert.equal(returned.result.set.state,'draft');assert.equal((await f.postBudget('submit_budget',{report:budgetPin(other.events.P9BR!),reason:'Old figures'},returned)).statusCode,409);
}));

test('P9BT corrects returned staffing and allocated overhead, retains old totals, and independently approves a true zero budget',async()=>{
  const f=await budgetFixture();try{
    const first=await seedBudgetThrough('P9BS',budgetOps(f)),events=first.events;
    let head=await f.saveBudget('return_budget',{submission:budgetPin(first.head!),reason:'Crew size was overstated.'},first.head,'reviewer');
    const withdraw=(lineRef:string)=>({lineRef,reason:'Correct the returned draft.'});
    assert.equal((await f.postBudget('withdraw_budget_line',withdraw('CREW'),head)).statusCode,409);
    head=await f.saveBudget('withdraw_budget_line',withdraw('BURDEN'),head);
    head=await f.saveBudget('withdraw_budget_line',withdraw('CREW'),head);
    head=await f.saveBudget('plan_headcount',{...events.P9BK!.data,headcount:'1'},head);
    head=await f.saveBudget('plan_labor_burden',events.P9BL!.data,head);
    head=await f.saveBudget('withdraw_budget_line',withdraw('SHOP'),head);
    assert.equal(head.result.withdrawnPool.allocations.length,2);
    assert.equal((await f.get(budgetPath+'/'+head.workbookId)).json().workbook.pools.length,0);
    const report=await f.saveBudget('calculate_budget',{reason:'Recalculate corrected hiring and premises assumptions.'},head);
    assert.equal(report.result.report.totals.expenseCents,'5050000');
    assert.equal(events.P9BR!.result.report.totals.expenseCents,'9400000');
    const submission=await f.saveBudget('submit_budget',{report:budgetPin(report),reason:'Resubmitted.'},report);
    head=await f.saveBudget('approve_budget',{submission:budgetPin(submission),reason:'Reviewed corrected staffing.'},submission,'reviewer');
    assert.equal((await f.postBudget('withdraw_budget_line',withdraw('CREW'),head)).statusCode,409);
    const opening=await f.saveBudget('create_budget',{title:'Zero activity launch',startMonth:'2026-01',reason:'No opening budget activity.'});
    const zero=await f.saveBudget('calculate_budget',{reason:'Review twelve empty months.'},opening);
    assert.equal(zero.result.report.months.length,12);assert.equal(zero.result.report.totals.expenseCents,'0');
    assert.equal(zero.result.report.totals.grossMarginBps,null);
    const handed=await f.saveBudget('submit_budget',{report:budgetPin(zero),reason:'Colleague submitted the original calculation.'},zero,'reviewer');
    assert.equal((await f.postBudget('approve_budget',{submission:budgetPin(handed),reason:'Cannot approve own original calculation.'},handed)).statusCode,409);
    const sentBack=await f.saveBudget('return_budget',{submission:budgetPin(handed),reason:'Let the budget preparer submit this calculation.'},handed);
    const prepared=await f.saveBudget('calculate_budget',{reason:'Preparer checks and resubmits zero.'},sentBack);
    const submitted=await f.saveBudget('submit_budget',{report:budgetPin(prepared),reason:'Zero activity submitted.'},prepared);
    const approved=await f.saveBudget('approve_budget',{submission:budgetPin(submitted),reason:'Second person confirms zero.'},submitted,'reviewer');
    assert.equal(approved.result.totals.netIncomeCents,'0');
  }finally{await f.close();}
});

test('P9BU creates a named scenario anchored to its independently reviewed budget',()=>checkBudgetPhase('P9BU','create_scenario',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.scenario.baseline,budgetPin(events.P9BT!));assert.equal((await f.postBudget(action,sample,e)).statusCode,409);assert.equal((await f.postBudget(action,{...sample,label:'Different',baseline:budgetPin(events.P9BS!)},e)).statusCode,409);
}));

test('P9BV reprices only volume-driven income and replaces a prior selling-price assumption',()=>checkBudgetPhase('P9BV','stress_sales',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.affectedLines,['NEW']);assert.equal(e.result.months[2].scenarioCents,'110000');assert.equal(e.result.months[2].differenceCents,'10000');const newer=await f.saveBudget(action,{...sample,changeBps:'-10000'},e);assert.equal(newer.result.months[2].scenarioCents,'0');assert.equal(newer.result.replaces.sha256,e.sha256);assert.equal((await f.postBudget(action,{...sample,changeBps:'-10001'},newer)).statusCode,400);
}));
test('P9BV applies the scenario rate to fractional unit economics before rounding the monthly selling amount',async()=>{
  const f=await budgetFixture();try{
    const draft=await seedBudgetCase('P9BI',budgetOps(f));
    let h=await f.saveBudget('plan_revenue_units',{...draft.sample,units:'2.375',unitPriceCents:'1999'},draft.head);
    h=await f.saveBudget('calculate_budget',{reason:'Fractional volume plan.'},h);
    h=await f.saveBudget('submit_budget',{report:budgetPin(h),reason:'Submitted.'},h);
    h=await f.saveBudget('approve_budget',{submission:budgetPin(h),reason:'Independently accepted.'},h,'reviewer');
    const s=await f.saveBudget('create_scenario',{baseline:budgetPin(h),label:'10 percent',reason:'Price sensitivity.'},h);
    const changed=await f.saveBudget('stress_sales',{scenario:budgetPin(s),changeBps:1000,reason:'Increase price.'},s);
    assert.equal(changed.result.months[0].baselineCents,'4748');
    assert.equal(changed.result.months[0].scenarioCents,'5222');
  }finally{await f.close();}
});

test('P9BW changes direct unit costs without changing the sales volume or the baseline',()=>checkBudgetPhase('P9BW','stress_direct_cost',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.affectedLines,['MATERIAL']);assert.equal(e.result.months[2].scenarioCents,'72000');assert.equal(e.result.months[2].differenceCents,'12000');assert.equal(events.P9BR!.result.report.months[2].costOfSalesCents,'60000');
}));

test('P9BX adjusts staffing and burden together without changing recurring overhead or capex',()=>checkBudgetPhase('P9BX','stress_workforce',async({f,action,e,sample,events})=>{
  assert.deepEqual(e.result.affectedLines,['CREW','BURDEN']);assert.equal(e.result.months[2].baselineCents,'675000');assert.equal(e.result.months[2].scenarioCents,'607500');
}));

test('P9BY combines compatible assumptions without compounding repeat entries or changing the approved budget',()=>checkBudgetPhase('P9BY','compare_scenario',async({f,action,e,sample,events})=>{
  const march=e.result.comparison.months[2],byCode=(code:string)=>march.rows.filter((r:V)=>r.code===code).reduce((n:bigint,r:V)=>n+BigInt(r.amountCents),0n);
  assert.equal(byCode('4000'),120000n);assert.equal(byCode('5000'),72000n);assert.equal(byCode('6100'),607500n);
  assert.equal(byCode('6200'),125000n);assert.equal(byCode('1500'),1200000n);assert.equal(march.capexCents,'1200000');
  assert.equal(march.scenarioGrossProfitCents,'48000');assert.equal(march.scenarioGrossMarginBps,'4000');
  assert.equal(e.result.comparison.label,'Price and staffing sensitivity');
  const c=e.result.comparison;assert.equal(c.assumptions.length,3);assert.equal(c.months[2].differenceCents,'65500');assert.equal(c.totals.differenceCents,'786000');assert.equal(c.months[2].baselineNetIncomeCents,events.P9BR!.result.report.months[2].netIncomeCents);const sibling=await f.saveBudget('create_scenario',{label:'No changes',baseline:budgetPin(events.P9BT!),reason:'Compare baseline'},e);const unchanged=await f.saveBudget(action,{scenario:budgetPin(sibling),reason:'Unchanged baseline'},sibling);assert.equal(unchanged.result.comparison.totals.differenceCents,'0');
}));

import {actualReason,january,populateActualSeal,seedActualBudget} from './helpers/fixture-budget-actuals.js';
test('P9BZ ties a separately sealed company month to an approved budget and rejects another period or corrupted reference',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data,sealed}=await seedActualBudget(f,'P9BZ');
    assert.equal((await f.postBudget(action,{...data,month:'2026-02'},head)).statusCode,409);
    assert.equal((await f.postBudget(action,{...data,seal:{...data.seal,sha256:'0'.repeat(64)}},head)).statusCode,409);
    const {createBudgetActualSeal}=await import('./helpers/fixture-budget-seal.js');
    const foreign=await createBudgetActualSeal(f.db,f.source,f.sourceReviewer,{month:january,balances:[]});
    assert.equal((await f.postBudget(action,{...data,seal:foreign.groupPin},head)).statusCode,404);
    const {groupCloseCase}=await import('./helpers/fixture-group-close.js');
    const consolidated=await groupCloseCase(f,'Y');
    const groupSeal=await f.saveGroup('seal_group_close',{approval:budgetPin(consolidated.approval!),reason:actualReason},consolidated.head,'reviewer');
    assert.equal((await f.postBudget(action,{...data,month:'2026-03',seal:budgetPin(groupSeal)},head)).statusCode,409);
    const attached=await f.saveBudget(action,data,head);
    assert.deepEqual(attached.data.seal,sealed.groupPin);assert.equal(attached.result.netIncomeCents,'37500');
    assert.equal((await f.postBudget(action,data,attached)).statusCode,409);
    const corrected=await populateActualSeal(f,january,'38000');
    const replacement=await f.saveBudget(action,{...data,seal:corrected.groupPin},attached);
    assert.equal(replacement.result.supersedes.sha256,attached.sha256);
    assert.equal((await f.postBudget(action,data,replacement)).statusCode,409);
    const other=await f.saveBudget('create_budget',{title:'Separate company',startMonth:january,reason:actualReason},null,'source');
    assert.equal((await f.get(budgetPath+'/'+attached.workbookId,'source')).statusCode,404);
    assert.equal((await f.get(budgetPath+'/'+other.workbookId,'admin')).statusCode,404);
  }finally{await f.close();}
});

test('P9CA compares monthly earnings and account totals in exact cents and distinguishes favorable from unfavorable impacts',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data}=await seedActualBudget(f,'P9CA');
    assert.equal((await f.postBudget(action,{...data,month:'2026-02'},head)).statusCode,409);
    const comparison=await f.saveBudget(action,data,head),compared=comparison.result,roof=compared.rows.find((r:V)=>r.account==='4000');
    assert.equal(roof.actualCents,'37500');assert.equal(roof.profitImpactCents,String(37500n-BigInt(roof.budgetCents)));
    assert.equal(roof.effect,'unfavorable');assert.equal(compared.actualNetIncomeCents,'37500');
    const expense=compared.rows.find((r:V)=>r.classification==='expense'&&BigInt(r.budgetCents)>0n);
    assert.equal(expense.actualCents,'0');assert.equal(expense.profitImpactCents,expense.budgetCents);assert.equal(expense.effect,'favorable');
    assert.equal(compared.netIncomeVarianceCents,String(37500n-BigInt(compared.budgetNetIncomeCents)));
    const {createBudgetActualSeal}=await import('./helpers/fixture-budget-seal.js');
    const unexpected=await createBudgetActualSeal(f.db,f.admin,f.reviewer,{month:january,balances:[
      {code:'CASH',label:'Cash',classification:'asset',debitCents:'35000',creditCents:'0'},
      {code:'4000',label:'Income',classification:'income',debitCents:'0',creditCents:'37500'},
      {code:'OTHER',label:'Emergency permit',classification:'expense',debitCents:'2500',creditCents:'0'},
    ]});
    const reissued=await f.saveBudget('attach_sealed_actuals',{month:january,seal:unexpected.groupPin,reason:actualReason},comparison);
    const amended=(await f.saveBudget(action,data,reissued)).result;
    assert.equal(amended.actualNetIncomeCents,'35000');
    assert.ok(amended.rows.some((r:V)=>r.account==='OTHER'&&r.budgetCents==='0'&&r.profitImpactCents==='-2500'));
  }finally{await f.close();}
});

test('P9CB identifies missing fiscal months and counts only documented months in comparable year-to-date totals',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data}=await seedActualBudget(f,'P9CB');
    const empty=await seedBudgetThrough('P9BT',budgetOps(f));
    const missing=(await f.saveBudget(action,data,empty.head)).result;
    assert.deepEqual(missing.coveredMonths,[]);assert.equal(missing.actualNetIncomeCents,null);
    const first=await f.saveBudget(action,data,head);
    assert.deepEqual(first.result.missingMonths,['2026-02']);assert.deepEqual(first.result.coveredMonths,[january]);
    assert.equal(first.result.complete,false);assert.equal(first.result.actualNetIncomeCents,'37500');
    const feb=await populateActualSeal(f,'2026-02','12500');
    const next=await f.saveBudget('attach_sealed_actuals',{month:'2026-02',seal:feb.groupPin,reason:actualReason},first);
    const ytd=(await f.saveBudget(action,data,next)).result;
    assert.deepEqual(ytd.missingMonths,[]);assert.equal(ytd.complete,true);assert.equal(ytd.actualNetIncomeCents,'50000');
    assert.equal(ytd.budgetNetIncomeCents,ytd.fullPeriodBudgetNetIncomeCents);
  }finally{await f.close();}
});

test('P9CC attributes supported branch and department amounts once, shows the unallocated balance and prevents over-attribution',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data,branch}=await seedActualBudget(f,'P9CC');
    const dim=data.distribution[0],post=(distribution:V[])=>f.postBudget(action,{...data,distribution},head);
    assert.equal((await post([{...dim,amountCents:'37501'}])).statusCode,400);
    assert.equal((await post([dim,dim])).statusCode,400);
    assert.equal((await post([{...dim,branch:randomUUID()}])).statusCode,400);
    const first=await f.saveBudget(action,data,head);
    assert.equal(first.result.allocatedCents,'22500');assert.equal(first.result.unallocatedCents,'15000');
    const full=await f.saveBudget(action,{...data,distribution:[dim,{branch,department:'INSTALL',amountCents:'15000'}]},first);
    assert.equal(full.result.unallocatedCents,'0');assert.equal(full.result.companyActualCents,'37500');
    const withdrawn=await f.saveBudget(action,{...data,distribution:[],reason:'Withdraw unsupported department split after review.'},full);
    assert.equal(withdrawn.result.supersedes.sha256,full.sha256);assert.equal(withdrawn.result.unallocatedCents,'37500');
    const {createBudgetActualSeal}=await import('./helpers/fixture-budget-seal.js');
    const zero=await createBudgetActualSeal(f.db,f.admin,f.reviewer,{month:'2026-02',balances:[
      {code:'CASH',label:'Cash',classification:'asset',debitCents:'100',creditCents:'0'},
      {code:'EQUITY',label:'Capital',classification:'equity',debitCents:'0',creditCents:'100'},
      {code:'4000',label:'Income',classification:'income',debitCents:'0',creditCents:'0'},
    ]});
    const feb=await f.saveBudget('attach_sealed_actuals',{month:'2026-02',seal:zero.groupPin,reason:actualReason},withdrawn);
    assert.equal((await f.postBudget(action,{...data,month:'2026-02',distribution:[{...dim,amountCents:'-1'}]},feb)).statusCode,400);
  }finally{await f.close();}
});

import {operatingScenario} from './helpers/fixture-budget-outlook.js';
test('P9CD substitutes actuals once, models only future months from an optional exact scenario and rejects superseded assumptions',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data,events}=await seedActualBudget(f,'P9CD');
    assert.equal((await f.postBudget(action,{...data,throughMonth:'2026-02'},head)).statusCode,409);
    const defaultOutlook=await f.saveBudget(action,data,head),r=defaultOutlook.result;
    assert.equal(r.months.length,12);assert.equal(r.months.filter((m:V)=>m.basis==='actual').length,1);
    assert.equal(r.months[0].netIncomeCents,'37500');assert.equal(r.months[0].allocations[0].unallocatedCents,'15000');
    assert.equal(r.months[0].seal.sha256,events.P9BZ!.data.seal.sha256);
    assert.ok(r.months.slice(1).every((m:V)=>m.basis==='budget'&&m.rows.every((row:V)=>row.actualCents===null)));
    const future=r.months.slice(1).reduce((s:bigint,m:V)=>s+BigInt(m.budgetNetIncomeCents),0n);
    assert.equal(r.netIncomeCents,String(37500n+future));
    const {source,comparison}=await operatingScenario(f,defaultOutlook,events.P9BT!);
    const chosen={...data,scenarioComparison:budgetPin(comparison)};
    const scenario=await f.saveBudget(action,chosen,comparison),forecast=scenario.result;
    assert.deepEqual(forecast.months[0],r.months[0]);assert.equal(forecast.scenarioLabel,'Weather sensitivity');
    assert.equal(BigInt(forecast.netIncomeCents)-BigInt(r.netIncomeCents),720500n);
    for(const m of forecast.months.slice(1)){
      assert.equal(m.basis,'scenario');assert.deepEqual(m.scenarioComparison,budgetPin(comparison));
      const profit=m.rows.reduce((n:bigint,row:V)=>n+BigInt(row.amountCents)*(row.classification==='income'?1n:-1n),0n);
      assert.equal(String(profit),m.netIncomeCents);assert.ok(m.rows.every((row:V)=>row.actualCents===null));
    }
    const stale=await f.saveBudget('stress_sales',{...source,changeBps:'2500'},scenario);
    assert.equal((await f.postBudget(action,chosen,stale)).statusCode,409);
    const baseline=await f.saveBudget(action,data,stale);
    assert.equal(baseline.result.reportSha256,r.reportSha256);
  }finally{await f.close();}
});

test('P9CE pins a controller explanation to the original actual and dollar difference and keeps prior wording after a correction',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data,events}=await seedActualBudget(f,'P9CE');
    assert.equal((await f.postBudget(action,{...data,month:'2026-02'},head)).statusCode,409);
    const original=await f.saveBudget(action,data,head);
    const updated=await f.saveBudget(action,{...data,explanation:'Corrected cause after branch review.'},original);
    assert.equal(updated.result.supersedes.sha256,original.sha256);
    assert.equal(updated.result.actualCents,'37500');assert.equal(updated.result.actuals.sha256,events.P9BZ!.sha256);
    const saved=(await f.get(budgetPath+'/'+head.workbookId)).json().history;
    assert.equal(saved[original.revision-1].result.explanation,data.explanation);
  }finally{await f.close();}
});

test('P9CF independently approves exact forecasts and explanations, and defers approval after the source month is restated',async()=>{
  const f=await budgetFixture();try{
    const {head,action,data}=await seedActualBudget(f,'P9CF');
    assert.equal((await f.postBudget(action,data,head,'admin')).statusCode,409);
    const approved=await f.saveBudget(action,data,head,'reviewer');
    assert.equal(approved.result.explanations.length,1);assert.ok(approved.result.unexplained.length>0);
    assert.equal((await f.postBudget(action,data,approved,'reviewer')).statusCode,409);
    const draft=await f.saveBudget('build_rolling_outlook',{throughMonth:january,reason:actualReason},approved);
    const revised=await populateActualSeal(f,january,'38500');
    const updated=await f.saveBudget('attach_sealed_actuals',{seal:revised.groupPin,month:january,reason:actualReason},draft);
    assert.equal((await f.postBudget(action,{...data,outlook:budgetPin(draft)},updated,'reviewer')).statusCode,409);
    const next=await f.saveBudget('build_rolling_outlook',{throughMonth:january,reason:actualReason},updated);
    assert.equal(BigInt(next.result.netIncomeCents)-BigInt(approved.result.netIncomeCents),1000n);
  }finally{await f.close();}
});

test('P9CG downloads the approved, formula-safe CSV with identical historical figures after a later actual restatement and denies unrelated entities',async()=>{
  const {createHash}=await import('node:crypto');
  const f=await budgetFixture();try{
    const {head,action,data,events}=await seedActualBudget(f,'P9CG');
    const saved=await f.saveBudget(action,data,head),url=budgetPath+'/'+head.workbookId+'/exports/'+saved.revision+'.csv?sha256=';
    const received=await f.get(url+saved.sha256);
    assert.equal(received.statusCode,200,received.body);assert.match(String(received.headers['content-type']),/text\/csv/);
    assert.equal(createHash('sha256').update(received.rawPayload).digest('hex'),saved.result.csvSha256);
    assert.match(received.body,/"'=January collections/);assert.ok(received.body.includes('year_total,USD'));
    assert.equal(saved.result.netIncomeCents,events.P9CF!.result.netIncomeCents);assert.ok(saved.result.rowCount>=13);
    assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);
    assert.equal((await f.get(url+saved.sha256,'source')).statusCode,404);
    assert.equal((await f.get(url+saved.sha256,'counter')).statusCode,403);
    const revised=await populateActualSeal(f,january,'38500');
    const updated=await f.saveBudget('attach_sealed_actuals',{month:january,seal:revised.groupPin,reason:actualReason},saved);
    assert.deepEqual((await f.get(url+saved.sha256)).rawPayload,received.rawPayload);
    const {source,comparison}=await operatingScenario(f,updated,events.P9BT!);
    const modeled=await f.saveBudget('build_rolling_outlook',{throughMonth:january,scenarioComparison:budgetPin(comparison),reason:actualReason},comparison);
    const signoff=await f.saveBudget('approve_outlook',{outlook:budgetPin(modeled),reason:actualReason},modeled,'reviewer');
    const exportEvent=await f.saveBudget(action,{approval:budgetPin(signoff),reason:actualReason},signoff);
    const address=budgetPath+'/'+head.workbookId+'/exports/'+exportEvent.revision+'.csv?sha256='+exportEvent.sha256;
    const file=await f.get(address);
    assert.equal(file.statusCode,200);assert.ok(file.body.includes('scenario_label,scenario_revision'));
    const incomeRow=file.body.split('\r\n').find(line=>line.startsWith('month_total,USD,2026-02,scenario,'));
    assert.ok(incomeRow?.includes(comparison.sha256));assert.ok(incomeRow?.includes('"Weather sensitivity"'));
    assert.ok(file.body.split('\r\n').find(line=>line.startsWith('month_total,USD,2026-01,actual,'))?.includes(revised.groupPin.sha256));
    await f.saveBudget('stress_sales',{...source,changeBps:'2000'},exportEvent);
    assert.deepEqual((await f.get(address)).rawPayload,file.rawPayload);
  }finally{await f.close();}
});
import {verifyApprovedBudgetRecovery} from './helpers/fixture-budget-recovery.js';
test('P9CG physically restores and reopens the approved outlook with identical CSV bytes and the original command receipt',verifyApprovedBudgetRecovery);
