import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {comparativeFixture,comparativePin,comparativePath} from './helpers/fixture-comparative.js';
import type {V} from '../src/comparative-statements/model.js';
test('P9CH starts a fresh adjacent monthly comparison with isolation, closed calendar months, and replay safety',async()=>{
  const f=await comparativeFixture();try{
    const data={title:'Roofing monthly comparison',currentMonth:'2024-01',reason:'January close reporting.'},key=randomUUID();
    const res=await f.postComparison('create_comparison',data,null,'admin',key);
    assert.equal(res.statusCode,201,res.body);
    const e=res.json().event,book=(await f.get(comparativePath+'/'+e.workbookId)).json().workbook;
    assert.deepEqual(book.periods,{prior:'2023-12',current:'2024-01'});
    assert.equal(book.priorClose,null);assert.equal(book.currentClose,null);
    assert.equal(book.periodEnd,'2024-01-31');
    assert.equal((await f.postComparison('create_comparison',data,null,'admin',key)).statusCode,200);
    assert.equal((await f.postComparison('create_comparison',{...data,title:'Changed title'},null,'admin',key)).statusCode,409);
    assert.equal((await f.postComparison('create_comparison',{...data,currentMonth:'2199-01'})).statusCode,400);
    assert.equal((await f.get(comparativePath+'/'+e.workbookId,'source')).statusCode,404);
    assert.equal((await f.get(comparativePath,'counter')).statusCode,403);
  }finally{await f.close();}
});

import {seedComparison,seedComparisonClose,cmpReason} from './helpers/fixture-comparative-path.js';
test('P9CI attaches the exact prior month seal and verifies independent zero evidence',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CI');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.set.priorClose.month,'2026-01');assert.equal(r.set.priorClose.netIncomeCents,'30000');
    const other=await f.saveComparison('create_comparison',{title:'New company',currentMonth:'2026-02',reason:cmpReason});
    const wrong=await seedComparisonClose(f,'current',true);
    assert.equal((await f.postComparison(s.action,{seal:wrong.groupPin,reason:cmpReason},other)).statusCode,409);
    const prior=await seedComparisonClose(f,'prior',true);
    const saved=await f.saveComparison(s.action,{seal:prior.groupPin,reason:cmpReason},other);
    assert.equal(saved.result.set.priorClose.documentedZero,true);assert.deepEqual(saved.result.set.priorClose.rows,[]);
  }finally{await f.close();}
});

test('P9CJ attaches an exact current company close and rejects reusing the prior month',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CJ');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.set.currentClose.month,'2026-02');assert.equal(r.set.currentClose.assetsCents,'210000');
    assert.equal((await f.postComparison(s.action,{...s.data,seal:s.events.P9CI!.data.seal},e)).statusCode,409);
    assert.equal((await f.get(comparativePath+'/'+e.workbookId,'source')).statusCode,404);
  }finally{await f.close();}
});

test('P9CK enumerates both new and discontinued chart accounts before mapping',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CK');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.chart.rows.find((x:V)=>x.code==='1100').status,'discontinued');
    assert.equal(r.chart.rows.find((x:V)=>x.code==='1110').status,'new');assert.equal(r.chart.rows.length,10);
  }finally{await f.close();}
});

test('P9CL maps a renamed account once without duplicating the balance or allowing a second use',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CL');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual([r.priorCode,r.currentCode,r.classification],['1100','1110','asset']);
    assert.equal((await f.postComparison(s.action,s.data,e)).statusCode,409);
    const next=await f.saveComparison('compare_chart_coverage',{reason:cmpReason},e);
    const matched=next.result.chart.rows.find((x:V)=>x.code==='1110');
    assert.equal(matched.status,'renamed');assert.equal(matched.changeCents,'6000');assert.equal(next.result.chart.rows.length,9);
  }finally{await f.close();}
});

test('P9CM validates the common reporting account classes and locks the one-to-one chart mapping',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CM');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.rowCount,9);assert.match(r.chartSha256,/^[a-f0-9]{64}$/);
    const saved=(await f.get(comparativePath+'/'+e.workbookId)).json().workbook;
    assert.equal(saved.chartValidation,r.chartSha256);assert.equal(saved.accounts.filter((x:V)=>x.classification==='asset').length,3);
  }finally{await f.close();}
});

test('P9CN compares two individual months of income without accumulating prior income into current revenue',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CN');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual([r.statement.prior.revenueCents,r.statement.current.revenueCents,r.statement.current.grossProfitCents],['60000','75000','50000']);
    assert.deepEqual([r.statement.prior.netIncomeCents,r.statement.current.netIncomeCents],['30000','38000']);
  }finally{await f.close();}
});

test('P9CO ties each comparative balance sheet to its own source close with current earnings included once',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CO');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual([r.statement.prior.assetsCents,r.statement.current.assetsCents],['160000','210000']);
    assert.deepEqual([r.statement.current.liabilitiesCents,r.statement.current.equityBeforeEarningsCents,r.statement.current.equityCents],['78000','94000','132000']);
  }finally{await f.close();}
});

test('P9CP computes signed account changes and rounded basis points using the absolute opening balance',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CP');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    const cash=r.rows.find((x:V)=>x.code==='1000'),ar=r.rows.find((x:V)=>x.code==='1110');
    assert.deepEqual([cash.changeCents,cash.changeBasisPoints,ar.changeBasisPoints],['31000','3100','3000']);
    const p=await f.saveComparison('create_comparison',{title:'New activity',currentMonth:'2026-02',reason:cmpReason});
    const zero=await seedComparisonClose(f,'prior',true);
    let h=await f.saveComparison('attach_prior_close',{seal:zero.groupPin,reason:cmpReason},p);
    h=await f.saveComparison('attach_current_close',{seal:s.events.P9CJ!.data.seal,reason:cmpReason},h);
    for(const a of ['compare_chart_coverage','validate_classifications','compare_income','compare_balance_sheets','calculate_variances'])h=await f.saveComparison(a,{reason:cmpReason},h);
    assert.equal(h.result.rows.find((x:V)=>x.code==='1000').changeBasisPoints,null);
  }finally{await f.close();}
});

test('P9CQ stores exact materiality cutoffs and rejects a disabled threshold pair',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CQ');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.set.threshold,{amountCents:'32000',basisPoints:0});
    assert.equal((await f.postComparison(s.action,{...s.data,amountCents:'0',basisPoints:'0'},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9CR finds material account changes at the exact approved boundary',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CR');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.register.rows.map((x:V)=>x.code),['3000']);
    const revised=await f.saveComparison('set_materiality',{amountCents:'31000',basisPoints:'0',reason:cmpReason},e);
    const equal=await f.saveComparison(s.action,s.data,revised);
    assert.deepEqual(equal.result.register.rows.map((x:V)=>x.code),['1000','3000']);
  }finally{await f.close();}
});

test('P9CS records a variance explanation for the selected material exception only',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CS');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.variance.changeCents,'34000');
    assert.equal((await f.postComparison(s.action,{...s.data,code:'4000'},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9CT requires an independent explanation decision and prevents reuse of the same approval',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CT');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.code,'3000');assert.equal(r.decision,'approve');
    assert.equal((await f.postComparison(s.action,s.data,e,'reviewer')).statusCode,409);
    const explained=await f.saveComparison('explain_variance',s.events.P9CS!.data,e,'admin');
    assert.equal((await f.postComparison(s.action,{...s.data,explanation:comparativePin(explained)},explained,'admin')).statusCode,409);
  }finally{await f.close();}
});

test('P9CU traces the prior and current codes of a renamed account to two distinct seals',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CU');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.prior.accountCode,'1100');assert.equal(r.current.accountCode,'1110');assert.notEqual(r.prior.traceSha256,r.current.traceSha256);
    assert.deepEqual(r.prior.seal,s.events.P9CI!.data.seal);assert.deepEqual(r.current.seal,s.events.P9CJ!.data.seal);
  }finally{await f.close();}
});

test('P9CV designates an asset as cash and refuses to present debt as a cash equivalent',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CV');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual([r.priorCents,r.currentCents],['100000','131000']);
    assert.equal((await f.postComparison(s.action,{...s.data,code:'2400'},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9CW classifies balance movements and prevents overlap with cash or equity',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CW');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.changeCents,'6000');assert.equal((await f.postComparison(s.action,{...s.data,code:'1000'},e)).statusCode,409);
    assert.equal((await f.postComparison(s.action,{...s.data,code:'3000'},e)).statusCode,409);
    const split={code:'1500',treatment:'documented_split',bucket:'mixed',sourceReference:'Equipment addition and noncash depreciation schedule',
      operatingCents:'1000',investingCents:'-14000',financingCents:'0',reason:cmpReason};
    assert.equal((await f.postComparison(s.action,{...split,investingCents:'-13000'},e)).statusCode,409);
    const result=await f.saveComparison(s.action,split,e);
    assert.equal(result.result.remainingCashEffectCents,'-13000');assert.equal(result.result.components.length,2);
    assert.deepEqual(result.result.priorSeal,s.events.P9CI!.data.seal);
  }finally{await f.close();}
});

test('P9CX retains the two sides of financed equipment and refuses to use the same debt increase twice',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CX');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.fundingRemainingCents,'0');assert.equal(r.receivingRemainingCents,'-8000');
    assert.equal((await f.postComparison(s.action,s.data,e)).statusCode,409);
    assert.equal((await f.postComparison(s.action,{...s.data,fromCode:'1500',toCode:'2400'},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9CY independently reviews all classified movements and balanced noncash exclusions',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CY');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.cashCodes,['1000']);assert.equal(r.classifications.length,6);assert.equal(r.noncashPairs.length,1);
    assert.equal((await f.postComparison(s.action,s.data,e,'admin')).statusCode,409);
    const d={code:'1500',treatment:'documented_split',bucket:'mixed',sourceReference:'Equipment subledger and service invoice after noncash finance.',
      operatingCents:'2000',investingCents:'-10000',financingCents:'0',reason:cmpReason};
    let mixed=await f.saveComparison('classify_movement',d,e);
    mixed=await f.saveComparison(s.action,s.data,mixed,'reviewer');
    assert.equal(mixed.result.classifications.find((c:V)=>c.code==='1500').bucket,'mixed');
    const another=await f.saveComparison('record_noncash_pair',{fromCode:'2000',toCode:'1500',amountCents:'100',reason:'Extra unpaid equipment.'},mixed);
    assert.equal((await f.postComparison(s.action,s.data,another,'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P9CZ freezes the reviewed comparison and prevents changes to cash treatment after freeze',async()=>{
  const f=await comparativeFixture();try{
    const s=await seedComparison(f,'P9CZ');
    const e=await f.saveComparison(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.basis.earnings,{priorCents:'30000',currentCents:'38000'});assert.equal(r.basis.rows.length,9);
    assert.equal(r.basis.basisSha256,s.events.P9CY!.result.basisSha256);
    assert.equal((await f.postComparison('designate_cash',{code:'1000',designation:'remove',reason:cmpReason},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9CZ freezes two independently attested zero months for a company starting from scratch',async()=>{
  const f=await comparativeFixture();try{
    let head=await f.saveComparison('create_comparison',{title:'First company report',currentMonth:'2026-02',reason:cmpReason});
    for(const side of ['prior','current'] as const){
      const seal=await seedComparisonClose(f,side,true);
      head=await f.saveComparison('attach_'+side+'_close',{seal:seal.groupPin,reason:cmpReason},head);
    }
    for(const action of ['compare_chart_coverage','validate_classifications','compare_income','compare_balance_sheets'])
      head=await f.saveComparison(action,{reason:cmpReason},head);
    assert.equal((await f.postComparison('review_cash_basis',{reason:cmpReason},head)).statusCode,409);
    const reviewed=await f.saveComparison('review_cash_basis',{reason:cmpReason},head,'reviewer');
    const frozen=await f.saveComparison('freeze_comparison_basis',{review:comparativePin(reviewed),reason:cmpReason},reviewed);
    assert.deepEqual(frozen.result.basis.cashCodes,[]);assert.deepEqual(frozen.result.basis.earnings,{priorCents:'0',currentCents:'0'});
    assert.deepEqual(frozen.result.basis.rows,[]);assert.equal(frozen.result.basis.sources.prior.id===frozen.result.basis.sources.current.id,false);
  }finally{await f.close();}
});

import {seedComparativeCash} from './helpers/fixture-comparative-cash.js';
test('P9DA ties opening cash to the prior sealed cash account across periods',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,events}=await seedComparativeCash(f,'P9DA');
    const other=await f.postComparison(action,{...data,basis:comparativePin(events.P9CY!)},head);
    assert.equal(other.statusCode,409);
    const e=await f.saveComparison(action,data,head);
    assert.equal(e.result.openingCashCents,'100000');assert.equal(e.result.reportedClosingCents,'131000');
    assert.equal(e.result.rows.length,1);assert.equal(e.result.rows[0].code,'1000');
  }finally{await f.close();}
});

test('P9DB reconciles operating working capital to current month earnings',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DB');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.earningsCents,'38000');assert.equal(result.movementCents,'-3000');
    assert.equal(result.netFlowCents,'35000');assert.deepEqual(result.rows.map((r:V)=>r.code).sort(),['1110','2000']);
  }finally{await f.close();}
});

test('P9DC excludes equipment acquired on credit from investing cash',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DC');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.rows[0].grossEffectCents,'-13000');assert.equal(result.rows[0].excludedNoncashCents,'-5000');assert.equal(result.netFlowCents,'-8000');
  }finally{await f.close();}
});

test('P9DD separates cash capital and prior earnings transfers from debt-financed equipment',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DD');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.rows[0].excludedNoncashCents,'5000');assert.equal(result.rows[0].cashEffectCents,'0');
    assert.equal(result.capitalMovementCents,'4000');assert.equal(result.netFlowCents,'4000');assert.equal(result.priorEarningsTransferCents,'30000');
    assert.equal((await f.postComparison(action,{...data,signedCapitalCents:'3999'},saved)).statusCode,409);
    assert.equal((await f.postComparison(action,{...data,signedCapitalCents:'4e3'},saved)).statusCode,400);
  }finally{await f.close();}
});

test('P9DE reports a paired debt and equipment transaction once with supporting evidence',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DE');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.disclosedCents,'5000');assert.equal(result.pairs.length,1);assert.equal(result.pairs[0].fromCode,'2400');assert.equal(result.pairs[0].toCode,'1500');
  }finally{await f.close();}
});

test('P9DF ties the three activity sections to the independently sealed closing cash',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DF');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.netChangeCents,'31000');assert.equal(result.calculatedClosingCents,'131000');
    assert.equal(result.reportedClosingCents,'131000');assert.equal(result.differenceCents,'0');assert.deepEqual(result.noncash,comparativePin(events.P9DE!));
  }finally{await f.close();}
});
test('P9DF separates a documented equipment purchase and depreciation without misclassifying operating cash',async()=>{
  const f=await comparativeFixture();try{
    const {seedComparison}=await import('./helpers/fixture-comparative-path.js');
    const {head}=await seedComparison(f,'P9CX');
    const reason='The asset register shows a $140 equipment purchase and $10 depreciation; the $50 borrowing was received as cash.';
    let prior=await f.saveComparison('classify_movement',{code:'1500',treatment:'documented_split',bucket:'mixed',
      sourceReference:'February equipment register, supplier invoice, loan bank deposit and depreciation schedule',
      operatingCents:'1000',investingCents:'-14000',financingCents:'0',reason},head);
    const review=await f.saveComparison('review_cash_basis',{reason},prior,'reviewer');
    const basis=await f.saveComparison('freeze_comparison_basis',{review:comparativePin(review),reason},review);
    const opening=await f.saveComparison('open_cash_bridge',{basis:comparativePin(basis),reason},basis);
    const data={opening:comparativePin(opening),reason};
    const operating=await f.saveComparison('calculate_operating_cash',data,opening);
    const investing=await f.saveComparison('calculate_investing_cash',data,operating);
    const financing=await f.saveComparison('calculate_financing_cash',{...data,signedCapitalCents:'4000',capitalReference:'Owner statement and deposit receipt'},investing);
    prior=await f.saveComparison('disclose_noncash_activity',data,financing);
    const reconciled=await f.saveComparison('reconcile_closing_cash',data,prior);
    assert.equal(operating.result.netFlowCents,'36000');assert.equal(investing.result.netFlowCents,'-14000');
    assert.equal(financing.result.netFlowCents,'9000');assert.equal(reconciled.result.netChangeCents,'31000');assert.equal(reconciled.result.differenceCents,'0');
    const parts=[...operating.result.rows,...investing.result.rows,...financing.result.rows].filter(r=>r.code==='1500');
    assert.equal(parts.reduce((total,r)=>total+BigInt(r.cashEffectCents),0n),-13000n);
    assert.ok(parts.every(r=>r.reference.includes('depreciation schedule')&&r.classificationEdition.sha256));
  }finally{await f.close();}
});

test('P9DG includes prior earnings once in reported beginning equity',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DG');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.openingAccountCents,'60000');assert.equal(result.priorEarningsCents,'30000');assert.equal(result.openingEquityCents,'90000');
  }finally{await f.close();}
});

test('P9DH carries the native financing proof and separately tracks noncash owner transactions',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DH');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.capitalMovementCents,'4000');assert.equal(result.currentEarningsCents,'38000');assert.equal(result.noncashEquityCents,'0');
    assert.deepEqual(result.financing,comparativePin(events.P9DD!));assert.equal(result.capitalReference,events.P9DD!.data.capitalReference);
  }finally{await f.close();}
});

test('P9DI ties opening equity, current earnings and capital activity to closing equity',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DI');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.calculatedEquityCents,'132000');assert.equal(result.reportedEquityCents,'132000');assert.equal(result.differenceCents,'0');
  }finally{await f.close();}
});

test('P9DJ reconciles the cash and equity schedules to income and the closing balance sheet',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DJ');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.cashDifferenceCents,'0');assert.equal(result.equityDifferenceCents,'0');
    assert.equal(result.currentEarningsCents,'38000');assert.equal(result.reportedEquityCents,'132000');assert.deepEqual(result.balance,comparativePin(events.P9CO!));
  }finally{await f.close();}
});

test('P9DK retains prior commentary when a preparer corrects the same comparison note',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DK');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.commentary,data.commentary);assert.equal(result.supersedes,null);
    const correction=await f.saveComparison(action,{...data,commentary:'Revised explanation from the controller.'},saved);
    assert.deepEqual(correction.result.supersedes,comparativePin(saved));
  }finally{await f.close();}
});

test('P9DL requires an independent reviewer and freezes the explanatory notes, reconciliations and original closes',async()=>{
  const f=await comparativeFixture();try{
    const {head,action,data,actor,events}=await seedComparativeCash(f,'P9DL');
    const saved=await f.saveComparison(action,data,head,actor),result=saved.result;
    assert.equal(result.report.cash.calculatedClosingCents,'131000');assert.equal(result.report.equity.calculatedEquityCents,'132000');
    assert.equal(result.report.exceptions[0].code,'3000');assert.match(result.packetSha256,/^[0-9a-f]{64}$/);
    assert.equal((await f.postComparison(action,data,saved,'admin')).statusCode,409);
    assert.equal((await f.postComparison('annotate_comparison',{...events.P9DK!.data,commentary:'Change after approval'},saved)).statusCode,409);
  }finally{await f.close();}
});

test('P9DM downloads a scoped checksum-pinned and spreadsheet-safe comparative CSV',async()=>{
  const {createHash}=await import('node:crypto');
  const f=await comparativeFixture();try{
    const {head,action,data,events}=await seedComparativeCash(f,'P9DM');
    const saved=await f.saveComparison(action,data,head),url=comparativePath+'/'+saved.workbookId+'/exports/'+saved.revision+'.csv?sha256=';
    const file=await f.get(url+saved.sha256);
    assert.equal(file.statusCode,200,file.body);assert.match(String(file.headers['content-type']),/text\/csv/);
    assert.match(String(file.headers['content-disposition']),/attachment/);assert.match(String(file.headers['cache-control']),/no-store/);
    assert.equal(createHash('sha256').update(file.rawPayload).digest('hex'),saved.result.csvSha256);
    assert.ok(file.body.includes("\"'=Operating cash"));assert.ok(file.body.includes('35000'));assert.ok(file.body.includes('-8000'));
    assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);assert.equal((await f.get(url+saved.sha256,'counter')).statusCode,403);
    assert.equal((await f.get(url+saved.sha256,'source')).statusCode,404);
    await f.saveComparison('open_cash_bridge',{basis:comparativePin(events.P9CZ!),reason:'New edition after export.'},saved);
    assert.deepEqual((await f.get(url+saved.sha256)).rawPayload,file.rawPayload);
  }finally{await f.close();}
});

test('P9DN serves a reproducible scoped JSON packet with signed statement, evidence and reviewed exceptions',async()=>{
  const {createHash}=await import('node:crypto');
  const f=await comparativeFixture();try{
    const {head,action,data,events}=await seedComparativeCash(f,'P9DN');
    const saved=await f.saveComparison(action,data,head),url=comparativePath+'/'+saved.workbookId+'/exports/'+saved.revision+'.json?sha256=';
    const file=await f.get(url+saved.sha256);
    assert.equal(file.statusCode,200,file.body);assert.match(String(file.headers['content-type']),/application\/json/);
    const packet=file.json();assert.equal(packet.report.basis.periods.current,'2026-02');assert.equal(packet.report.cash.calculatedClosingCents,'131000');
    assert.equal(packet.report.equity.calculatedEquityCents,'132000');assert.equal(packet.approvedBy,events.P9DL!.actor);
    assert.equal(packet.packetSha256,events.P9DM!.result.packetSha256);assert.equal(packet.report.exceptions[0].code,'3000');
    assert.equal(createHash('sha256').update(file.rawPayload).digest('hex'),saved.result.jsonSha256);
    assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);assert.equal((await f.get(url+saved.sha256,'source')).statusCode,404);
    assert.equal((await f.get(url+saved.sha256,'counter')).statusCode,403);
  }finally{await f.close();}
});
import {verifyComparativeRecovery} from './helpers/fixture-comparative-recovery.js';
test('P9DN physically restores the approved packet, command replay identity and historical export bytes',verifyComparativeRecovery);
