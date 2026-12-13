import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {managementFixture,managementPath,managementPin} from './helpers/fixture-management.js';
import type {V} from '../src/management-statements/model.js';
test('P9DO starts a blank monthly management workbook, respects entity scope, validates month, and safely replays',async()=>{
  const f=await managementFixture();try{
    const data={title:'February department results',month:'2024-02',reason:'First standalone company reporting period.'},key=randomUUID();
    const r=await f.postManagement('open_management_month',data,null,'admin',key);assert.equal(r.statusCode,201,r.body);
    const e=r.json().event,book=(await f.get(managementPath+'/'+e.workbookId)).json().workbook;
    assert.equal(book.periodEnd,'2024-02-29');assert.equal(book.close,null);assert.deepEqual(book.accounts,[]);
    assert.equal((await f.postManagement('open_management_month',data,null,'admin',key)).statusCode,200);
    assert.equal((await f.postManagement('open_management_month',{...data,title:'Changed name'},null,'admin',key)).statusCode,409);
    assert.equal((await f.postManagement('open_management_month',{...data,month:'2199-12'})).statusCode,400);
    assert.equal((await f.get(managementPath+'/'+e.workbookId,'source')).statusCode,404);
    assert.equal((await f.get(managementPath+'/forms','counter')).statusCode,403);
    assert.equal((await f.get(managementPath+'?search=department')).json().items[0].id,e.workbookId);
  }finally{await f.close();}
});

import {seedManagement,managementClose,mReason} from './helpers/fixture-management-path.js';
test('P9DP requires a sealed stand-alone close for the exact month and distinguishes new-company zero from missing',async()=>{
  const f=await managementFixture();try{
    const seed=await seedManagement(f,'P9DP'),e=await f.saveManagement(seed.action,seed.data,seed.head);
    assert.equal(e.result.set.close.netIncomeCents,'16000');assert.equal(e.result.set.accounts.length,4);
    const blank=await f.saveManagement('open_management_month',{title:'Zero management month',month:'2026-01',reason:mReason});
    assert.equal((await f.postManagement(seed.action,seed.data,blank)).statusCode,409);
    const seal=(await managementClose(f,'2026-01',true)).groupPin;
    const saved=await f.saveManagement(seed.action,{seal,reason:mReason},blank);
    assert.deepEqual(saved.result.set.accounts,[]);assert.equal(saved.result.set.close.netIncomeCents,'0');
    assert.equal((await f.get(managementPath+'/'+e.workbookId,'source')).statusCode,404);
  }finally{await f.close();}
});

test('P9DQ registers a scoped active branch and refuses duplicate or unauthorized branches',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DQ'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.branch.id,f.admin.branchIds[0]);assert.equal((await f.postManagement(s.action,s.data,e)).statusCode,409);
    assert.equal((await f.postManagement(s.action,{...s.data,branchId:randomUUID()},e)).statusCode,400);
  }finally{await f.close();}
});

test('P9DR registers unique canonical department codes',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DR'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.department.code,'SERVICE');assert.equal((await f.postManagement(s.action,{...s.data,code:'service'},e)).statusCode,409);
  }finally{await f.close();}
});

test('P9DS registers cost centers with unique scoped branch and department dimensions',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DS'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.center.department,'SERVICE');assert.equal((await f.postManagement(s.action,{...s.data,code:'ALTERNATE'},e)).statusCode,409);
    assert.equal((await f.postManagement(s.action,{...s.data,code:'OTHER',department:'UNREGISTERED'},e)).statusCode,400);
    const only=await f.saveManagement(s.action,{code:'BRANCH',label:'Branch-only overhead',branchId:f.admin.branchIds[0],reason:mReason},e);
    assert.equal(only.result.center.department,null);
  }finally{await f.close();}
});

test('P9DT ties each signed income statement class to the exact closed company source',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DT'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.chart.company,{revenueCents:'100000',costOfSalesCents:'60000',grossProfitCents:'40000',expenseCents:'24000',netIncomeCents:'16000'});
    assert.equal(r.chart.rows.length,4);assert.deepEqual(r.chart.seal,s.events.P9DP!.data.seal);
  }finally{await f.close();}
});

test('P9DU records direct attribution, preserves the company residual and requires explicit evidence for a gross zero',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DU'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const a=r.accountAllocation;assert.deepEqual([a.companyCents,a.allocatedCents,a.unassignedCents],['24000','14000','10000']);
    assert.equal((await f.postManagement(s.action,{...s.data,allocations:[{center:'SERVICE',amountCents:'24001'}]},e)).statusCode,409);
    assert.equal((await f.postManagement(s.action,{...s.data,account:'6100',allocations:[]},e)).statusCode,400);
    const zero=await f.saveManagement(s.action,{...s.data,account:'6100',allocations:[],zeroActivity:'confirmed_no_gross_activity'},e);
    assert.equal(zero.result.accountAllocation.method,'documented_zero');
  }finally{await f.close();}
});

test('P9DV preserves distinct signed activity in a net-zero expense account and rejects unsupported balancing differences',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DV'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual([r.positiveCents,r.negativeCents,r.accountAllocation.companyCents],['400','-400','0']);
    assert.equal(r.accountAllocation.slices.length,2);
    const lines=[...s.data.grossRows];lines[1]={...lines[1],amountCents:'-399'};
    assert.equal((await f.postManagement(s.action,{...s.data,grossRows:lines},e)).statusCode,409);
    const refund=s.data.grossRows.map((row:V,i:number)=>({...row,center:'SERVICE',reference:i?'Refund receipt':'Original charge'}));
    const same=await f.saveManagement(s.action,{...s.data,grossRows:refund},e);
    assert.deepEqual(same.result.accountAllocation.slices,refund);
    assert.deepEqual([same.result.positiveCents,same.result.negativeCents,same.result.accountAllocation.unassignedCents],['400','-400','0']);
    const duplicate=refund.map((row:V)=>({...row,reference:'Same evidence'}));
    assert.equal((await f.postManagement(s.action,{...s.data,grossRows:duplicate},same)).statusCode,400);
  }finally{await f.close();}
});

import {writeBudget} from '../src/operating-budgets/service.js';
test('P9DW accepts only a currently effective budget attribution and preserves the prior imported result after source withdrawal',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DW'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const p=r.proof;assert.equal(r.accountAllocation.allocatedCents,'65000');assert.deepEqual(p.seal,s.events.P9DP!.data.seal);
    const changed=await writeBudget(f.pool,f.admin,{workbook:p.attribution,action:'attribute_actuals',data:{month:'2026-02',account:'4000',
      distribution:[{branch:f.admin.branchIds[0],department:'SERVICE',amountCents:'60000'}],reference:'Corrected invoice allocation.',reason:mReason}},randomUUID());
    assert.equal((await f.postManagement(s.action,s.data,e)).statusCode,409);
    const edition=managementPin(changed.event!),command={attribution:edition,reason:mReason},key=randomUUID();
    const res=await f.postManagement(s.action,command,e,'admin',key);assert.equal(res.statusCode,201,res.body);const accepted=res.json().event;
    await writeBudget(f.pool,f.admin,{workbook:edition,action:'attribute_actuals',data:{month:'2026-02',account:'4000',distribution:[],reference:'Withdrawn',reason:mReason}},randomUUID());
    assert.equal((await f.postManagement(s.action,{attribution:edition,reason:mReason},accepted)).statusCode,409);
    const replay=await f.postManagement(s.action,command,e,'admin',key);assert.equal(replay.statusCode,200,replay.body);
    assert.equal(replay.json().event.sha256,accepted.sha256);
    const history=(await f.get(managementPath+'/'+e.workbookId)).json().history;
    assert.equal(history.find((x:V)=>x.sha256===e.sha256).result.accountAllocation.allocatedCents,'65000');
  }finally{await f.close();}
});

test('P9DX shows company, allocated and unassigned balances and distinguishes supported zero-net gross activity',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DX'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const rows=r.coverage.rows;assert.equal(rows.find((a:V)=>a.account==='4000').unassignedCents,'35000');
    assert.equal(rows.find((a:V)=>a.account==='6100').coverage,'supported');assert.equal(r.coverage.incompleteAccounts,3);
    assert.equal(rows.find((a:V)=>a.account==='5000').coverage,'unassigned');
  }finally{await f.close();}
});

test('P9DY defines an evidenced cost driver with distinct centers and positive exact weights',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DY'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.totalWeight,'3');assert.equal(r.driver.weights.length,2);
    assert.equal((await f.postManagement(s.action,{...s.data,weights:[{center:'SERVICE',weight:'0'},{center:'INSTALL',weight:'2'}]},e)).statusCode,400);
  }finally{await f.close();}
});

import {spreadShared} from '../src/management-statements/p9dz.js';
test('P9DZ distributes remaining shared cost once and rounds tied cents by stable center code',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9DZ'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.deepEqual(r.spread,[{center:'INSTALL',amountCents:'40000'},{center:'SERVICE',amountCents:'20000'}]);
    assert.equal(r.accountAllocation.unassignedCents,'0');assert.equal((await f.postManagement(s.action,s.data,e)).statusCode,409);
    const weights=[{center:'B',weight:'1'},{center:'A',weight:'1'}];
    assert.deepEqual(spreadShared(-1n,weights),[{center:'A',amountCents:'-1'},{center:'B',amountCents:'0'}]);
  }finally{await f.close();}
});

test('P9EA withdraws only the effective allocation and restores the previous supported account edition',async()=>{
  const f=await managementFixture();try{
    const importKey=randomUUID();let importHead:V|null|undefined;
    const ops={...f,saveManagement:async(action:string,data:V,head?:V|null,user='admin')=>{
      if(action!=='reuse_budget_attribution')return f.saveManagement(action,data,head,user);
      importHead=head;const res=await f.postManagement(action,data,head,user,importKey);assert.equal(res.statusCode,201,res.body);return res.json().event as V;
    }};
    const s=await seedManagement(ops,'P9EA'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.restored,null);assert.equal(r.restoredAmountCents,'0');
    assert.equal((await f.postManagement(s.action,s.data,e)).statusCode,409);
    const a=await f.saveManagement('assign_direct_costs',s.events.P9DU!.data,e);
    const b=await f.saveManagement('allocate_shared_balance',{account:'6000',weights:managementPin(s.events.P9DY!),reference:'Driver for residual overhead.',reason:mReason},a);
    const reverted=await f.saveManagement(s.action,{account:'6000',allocation:managementPin(b),reason:mReason},b);
    assert.deepEqual(reverted.result.restored,managementPin(a));assert.equal(reverted.result.restoredAmountCents,'14000');
    const original=s.events.P9DW!,du=await f.saveManagement('assign_direct_costs',{account:'4000',allocations:[{center:'SERVICE',amountCents:'70000'}],
      reference:'Replacement attribution proposal.',reason:mReason},reverted);
    const restored=await f.saveManagement(s.action,{account:'4000',allocation:managementPin(du),reason:mReason},du);
    assert.deepEqual(restored.result.restored,managementPin(original));
    assert.equal((await f.postManagement('reuse_budget_attribution',original.data,restored)).statusCode,409);
    assert.ok(importHead);const replay=await f.postManagement('reuse_budget_attribution',original.data,importHead,'admin',importKey);
    assert.equal(replay.statusCode,200,replay.body);assert.equal(replay.json().event.sha256,original.sha256);
  }finally{await f.close();}
});

test('P9EB submits the exact attribution policy, sealed cutoff, remaining exceptions and source freshness',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9EB'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const b=r.basis,ctx=b.reportingContext;assert.equal(ctx.entityId,f.admin.entityId);assert.equal(ctx.cutoff,'2026-02-28');assert.equal(ctx.currency,'USD');
    assert.deepEqual(ctx.sourceSeal,s.events.P9DP!.data.seal);assert.ok(Date.parse(ctx.sourceSealedAt));assert.match(ctx.policy.sha256,/^[0-9a-f]{64}$/);
    assert.equal(b.company.netIncomeCents,'16000');assert.equal(b.coverage.incompleteAccounts,2);
    assert.equal((await f.postManagement('assign_direct_costs',s.events.P9DU!.data,e)).statusCode,409);
  }finally{await f.close();}
});

test('P9EC approves the exact submitted policy with separation of duties and records unresolved coverage',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9EC'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    assert.equal(r.set.state,'approved');assert.equal(r.incompleteAccounts,2);
    assert.equal((await f.postManagement(s.action,s.data,e,'reviewer')).statusCode,409);
    const returned=await seedManagement(f,'P9EC');
    assert.equal((await f.postManagement(returned.action,returned.data,returned.head,'admin')).statusCode,409);
    const reopened=await f.saveManagement(returned.action,{...returned.data,decision:'request_changes'},returned.head,'reviewer');
    assert.equal(reopened.result.set.state,'draft');
  }finally{await f.close();}
});

test('P9EC prevents a weight author from signing off their own effective rule when another person allocated and submitted',async()=>{
  const f=await managementFixture();try{
    const ops={...f,saveManagement:(action:string,data:V,head?:V|null,user='admin')=>f.saveManagement(action,data,head,action==='define_shared_weights'?'reviewer':user)};
    const s=await seedManagement(ops,'P9EC');
    assert.equal((await f.postManagement(s.action,s.data,s.head,'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P9ED prepares branch income including an explicit company residual and the approved rule editions',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9ED'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const a=r.statement.groups.find((g:V)=>g.key===f.admin.branchIds[0]),u=r.statement.groups.find((g:V)=>g.key===null);
    assert.equal(a.totals.netIncomeCents,'5000');assert.equal(u.totals.netIncomeCents,'11000');
    assert.equal(r.statement.company.netIncomeCents,'16000');assert.equal(r.statement.reportingContext.policy.approval.sha256,s.events.P9EC!.sha256);
  }finally{await f.close();}
});

test('P9EE reports departmental margins using signed expense offsets and keeps unassigned results visible',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9EE'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const stat=r.statement.groups;assert.equal(stat.find((g:V)=>g.key==='SERVICE').totals.netIncomeCents,'44600');
    assert.equal(stat.find((g:V)=>g.key==='INSTALL').totals.netIncomeCents,'-39600');assert.equal(stat.find((g:V)=>g.key===null).totals.netIncomeCents,'11000');
  }finally{await f.close();}
});

test('P9EF reports exact individual center values without copying an entity balance into every center',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9EF'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const a=r.statement.groups.find((g:V)=>g.key==='INSTALL');
    assert.equal(a.accounts.find((x:V)=>x.code==='6100').amountCents,'-400');
    assert.equal(a.totals.expenseCents,'-400');assert.equal(r.statement.company.expenseCents,'24000');
  }finally{await f.close();}
});

test('P9EG reconciles every account across all three separately approved views and preserves the company source',async()=>{
  const f=await managementFixture();try{
    const s=await seedManagement(f,'P9EG'),e=await f.saveManagement(s.action,s.data,s.head,s.actor),r=e.result;
    const b=r.report;assert.equal(r.tied,true);assert.equal(b.views.length,3);assert.equal(b.company.netIncomeCents,'16000');
    assert.equal(b.reportingContext.definitionVersion,'roofus.management-statements.v1');assert.equal(b.rows.filter((x:V)=>x.account==='6100').length,2);
    assert.equal((await f.get(managementPath+'/'+e.workbookId,'source')).statusCode,404);
    const op=await f.saveManagement('open_management_month',{month:'2026-01',title:'Separate period',reason:mReason});
    assert.equal((await f.postManagement(s.action,s.data,op)).statusCode,409);
  }finally{await f.close();}
});

test('P9EG produces an independently approved zero-company report from a native close without importing a budget',async()=>{
  const f=await managementFixture();try{
    let h=await f.saveManagement('open_management_month',{month:'2026-01',title:'New company',reason:mReason});
    const seal=(await managementClose(f,'2026-01',true)).groupPin;
    h=await f.saveManagement('attach_management_close',{seal,reason:mReason},h);
    h=await f.saveManagement('inspect_management_chart',{reason:mReason},h);
    const submitted=await f.saveManagement('submit_management_basis',{reason:mReason},h);
    const review={submission:managementPin(submitted),decision:'approve',reason:mReason};
    assert.equal((await f.postManagement('review_management_basis',review,submitted)).statusCode,409);
    const approved=await f.saveManagement('review_management_basis',review,submitted,'reviewer');
    let prev=approved;const refs:V={};
    for(const [dim,action] of [['branch','prepare_branch_income'],['department','prepare_department_income'],['center','prepare_cost_center_income']] as const){
      prev=await f.saveManagement(action,{approval:managementPin(approved),reason:mReason},prev);refs[dim]=managementPin(prev);
    }
    const tied=await f.saveManagement('reconcile_management_views',{...refs,reason:mReason},prev);
    assert.equal(tied.result.report.company.netIncomeCents,'0');assert.deepEqual(tied.result.report.rows,[]);
    assert.equal(tied.result.report.coverage.incompleteAccounts,0);assert.deepEqual(tied.result.report.reportingContext.sourceSeal,seal);
  }finally{await f.close();}
});

import {seedManagementAdjustments} from './helpers/fixture-management-adjustments.js';
test('P9EH pins the sealed monthly company report and preserves distinct analysis editions',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EH');
    const saved=await f.saveManagement(action,data,head,actor);
    const report=events.P9EG!.result.report;
    assert.equal(saved.result.sourceSha256,report.statementSha256);
    assert.equal(saved.result.month,'2026-02');assert.equal(saved.result.company.netIncomeCents,'16000');
    assert.equal(saved.result.seal.sha256,report.seal.sha256);
    assert.equal((await f.postManagement(action,{...data,label:data.label.toUpperCase()},saved)).statusCode,409);
    const next=await f.saveManagement(action,{...data,label:'Controller alternate view'},saved);
    assert.notEqual(next.sha256,saved.sha256);assert.equal(next.result.sourceSha256,saved.result.sourceSha256);
  }finally{await f.close();}
});

test('P9EI proposes a signed account transfer only within available source balances',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EI');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.status,'pending');assert.equal(saved.result.fromAfterCents,'19000');assert.equal(saved.result.toAfterCents,'41000');
    for(const invalid of [{fromCenter:'INSTALL',toCenter:'INSTALL'},{transferCents:'20001'},{transferCents:'-1000'},{account:'1000'},{toCenter:'UNKNOWN'}])
      assert.equal((await f.postManagement(action,{...data,...invalid},saved)).statusCode,409);
    assert.equal((await f.postManagement(action,{...data,transferCents:'0'},saved)).statusCode,400);
    const credit=await f.saveManagement(action,{...data,account:'6100',fromCenter:'INSTALL',toCenter:'SERVICE',transferCents:'-200'},saved);
    assert.equal(credit.result.fromAfterCents,'-200');assert.equal(credit.result.toAfterCents,'200');
    const unassigned=await f.saveManagement(action,{...data,account:'6000',fromCenter:'@unassigned',toCenter:'INSTALL',transferCents:'35'},credit);
    assert.equal(unassigned.result.transfer.fromCenter,null);assert.equal(unassigned.result.fromAfterCents,'23965');
  }finally{await f.close();}
});

test('P9EJ lets the requester withdraw a pending transfer once',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EJ');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.status,'withdrawn');assert.deepEqual(saved.result.proposal,managementPin(events.P9EI!));
    assert.equal((await f.postManagement(action,data,saved)).statusCode,409);
    const req=await f.saveManagement(events.P9EI!.action,events.P9EI!.data,saved);
    assert.equal((await f.postManagement(action,{...data,proposal:managementPin(req)},req,'reviewer')).statusCode,409);
  }finally{await f.close();}
});

test('P9EK requires an independent decision and rechecks availability at acceptance',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EK');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.status,'approved');assert.notEqual(saved.actor,events.pendingTransfer!.actor);
    assert.equal((await f.postManagement(action,data,saved,'reviewer')).statusCode,409);
    const req=await f.saveManagement(events.pendingTransfer!.action,{...events.pendingTransfer!.data,transferCents:'18000'},saved);
    const req2=await f.saveManagement(req.action,req.data,req);
    assert.equal((await f.postManagement(action,{...data,proposal:managementPin(req)},req2,'admin')).statusCode,409);
    const ok=await f.saveManagement(action,{...data,proposal:managementPin(req)},req2,'reviewer');
    const exceeded=await f.postManagement(action,{...data,proposal:managementPin(req2)},ok,'reviewer');assert.equal(exceeded.statusCode,409,exceeded.body);
    const returned=await f.saveManagement(action,{...data,proposal:managementPin(req2),decision:'return'},ok,'reviewer');
    assert.equal(returned.result.status,'returned');assert.equal(returned.result.fromAfterCents,undefined);
  }finally{await f.close();}
});

test('P9EL reverses an approved transfer exactly once after independent authorization',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EL');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.status,'pending');assert.deepEqual(saved.result.transfer.original,managementPin(events.P9EK!));
    assert.equal(saved.result.transfer.fromCenter,'INSTALL');assert.equal(saved.result.transfer.toCenter,'SERVICE');assert.equal(saved.result.transfer.transferCents,'1000');
    assert.equal((await f.postManagement(action,data,saved)).statusCode,409);
    const decision={proposal:managementPin(saved),decision:'approve',reason:data.reason};
    assert.equal((await f.postManagement('decide_management_adjustment',decision,saved,'admin')).statusCode,409);
    const accepted=await f.saveManagement('decide_management_adjustment',decision,saved,'reviewer');
    assert.equal(accepted.result.toAfterCents,'20000');assert.equal(accepted.result.fromAfterCents,'40000');
    assert.equal((await f.postManagement(action,data,accepted)).statusCode,409);
    assert.equal((await f.postManagement(action,{...data,original:managementPin(accepted)},accepted)).statusCode,409);
  }finally{await f.close();}
});

test('P9EM applies only authorized transfers, retains original amounts and ties every center including unassigned',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EM');
    const saved=await f.saveManagement(action,data,head,actor);
    const rows=saved.result.rows as V[],service=rows.find(r=>r.account==='5000'&&r.center==='SERVICE')!,install=rows.find(r=>r.account==='5000'&&r.center==='INSTALL')!;
    assert.deepEqual([service.originalCents,service.adjustmentCents,service.amountCents],['20000','-2500','17500']);
    assert.deepEqual([install.originalCents,install.adjustmentCents,install.amountCents],['40000','2500','42500']);
    assert.equal(saved.result.company.netIncomeCents,'16000');assert.equal(saved.result.posted.length,3);
    assert.equal(rows.find(r=>r.account==='6000'&&r.center===null)!.amountCents,'24000');
    const proposed=await f.saveManagement(events.activeTransfer!.action,events.activeTransfer!.data,saved);
    const refreshed=await f.saveManagement(action,data,proposed);assert.deepEqual(refreshed.result.rows,saved.result.rows);
    assert.equal(refreshed.result.pending.length,1);assert.notEqual(refreshed.result.workflowSha256,saved.result.workflowSha256);
  }finally{await f.close();}
});

test('P9EN rolls adjusted accounts up through branches and departments without adding them together',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EN');
    const saved=await f.saveManagement(action,data,head,actor);
    const departments=saved.result.departments as V[],branches=saved.result.branches as V[];
    assert.equal(departments.find(d=>d.key==='INSTALL')!.rows.find((a:V)=>a.account==='5000').amountCents,'42500');
    assert.equal(departments.find(d=>d.key==='SERVICE')!.rows.find((a:V)=>a.account==='5000').amountCents,'17500');
    assert.equal(branches.find(d=>d.key===f.admin.branchIds[0])!.rows.find((a:V)=>a.account==='5000').amountCents,'60000');
    assert.equal(branches.find(d=>d.key===null)!.totals.netIncomeCents,'11000');
    const proposed=await f.saveManagement(events.activeTransfer!.action,events.activeTransfer!.data,saved);
    assert.equal((await f.postManagement(action,data,proposed)).statusCode,409);
  }finally{await f.close();}
});

test('P9EO proves each account and every dimension agree with the original company statement',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EO');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.differenceCents,'0');assert.equal(saved.result.sealedCompany.netIncomeCents,'16000');
    for(const a of saved.result.accounts){assert.equal(a.originalCents,a.adjustedCents);assert.equal(a.centerCents,a.originalCents);assert.equal(a.branchCents,a.originalCents);assert.equal(a.departmentCents,a.originalCents);}
    const netZero=saved.result.accounts.find((a:V)=>a.account==='6100');assert.equal(netZero.originalCents,'0');
    const proposed=await f.saveManagement(events.activeTransfer!.action,events.activeTransfer!.data,saved);
    assert.equal((await f.postManagement(action,data,proposed)).statusCode,409);
  }finally{await f.close();}
});

test('P9EP traces the original reallocation and its full reversal with reviewers and evidence references',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EP');
    const saved=await f.saveManagement(action,data,head,actor);
    const trace=saved.result.trace;assert.equal(trace.original.sha256,events.P9EK!.sha256);assert.equal(trace.transfer.transferCents,'1000');
    assert.deepEqual(trace.decisions.map((r:V)=>r.status),['approved','approved']);
    assert.equal(trace.decisions[1].outcome.sha256,events.reversalApproval!.sha256);
    for(const r of trace.decisions){assert.notEqual(r.requestedBy,r.decidedBy);assert.ok(r.transfer.reference);assert.ok(r.decisionReason);}
    const reverse=await f.saveManagement(action,{...data,decision:managementPin(events.reversalApproval!)},saved);
    assert.deepEqual(reverse.result.trace,trace);
  }finally{await f.close();}
});

test('P9EQ retains prior commentary and ties each revision to the reviewed account balances',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EQ');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.supersedes,null);assert.equal(saved.result.commentary,data.commentary);
    const next=await f.saveManagement(action,{...data,commentary:'Later supervisor explanation.'},saved);
    assert.deepEqual(next.result.supersedes,managementPin(saved));assert.equal(next.result.reconciliationSha256,saved.result.reconciliationSha256);
    assert.equal((await f.postManagement(action,{...data,commentary:' '},next)).statusCode,400);
  }finally{await f.close();}
});

test('P9ER freezes original attribution evidence, adjustments and independent decision history',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9ER');
    const saved=await f.saveManagement(action,data,head,actor);
    const p=saved.result.packet;
    assert.equal(p.company.netIncomeCents,'16000');assert.equal(p.rows.find((a:V)=>a.account==='5000'&&a.center==='SERVICE').amountCents,'17500');
    assert.equal(p.reportingContext.entityId,f.admin.entityId);assert.equal(p.reportingContext.policy.approval.sha256,events.P9EC!.sha256);
    assert.equal(p.source.coverage.rows.find((a:V)=>a.account==='4000').unassignedCents,'35000');
    assert.deepEqual(p.adjustmentRegister.map((e:V)=>e.status),['withdrawn','approved','approved','approved']);
    assert.equal(p.adjustments.length,2);
    const proposed=await f.saveManagement(events.activeTransfer!.action,events.activeTransfer!.data,saved);
    assert.equal((await f.postManagement(action,data,proposed)).statusCode,409);
  }finally{await f.close();}
});

test('P9ES requires independent signoff and freezes the exact prepared packet before export',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9ES');
    const saved=await f.saveManagement(action,data,head,actor);
    assert.equal(saved.result.packetSha256,events.P9ER!.result.packetSha256);
    assert.notEqual(saved.actor,events.P9ER!.actor);assert.deepEqual(saved.result.packet,managementPin(events.P9ER!));
    assert.equal((await f.postManagement(action,data,saved,'reviewer')).statusCode,409);
    const another=await f.saveManagement(events.P9ER!.action,events.P9ER!.data,saved);
    assert.equal((await f.postManagement(action,{...data,packet:managementPin(another)},another,'admin')).statusCode,409);
  }finally{await f.close();}
});

test('P9ET exports formula-safe approved CSV with company, source coverage, allocation policy and adjusted results',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9ET');
    const saved=await f.saveManagement(action,data,head,actor);
    const url=managementPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.csv?sha256=';
    const file=await f.get(url+saved.sha256);assert.equal(file.statusCode,200,file.body);assert.match(String(file.headers['content-type']),/text\/csv/);
    assert.ok(file.body.includes("'=February"));assert.ok(file.body.includes('17500'));assert.ok(file.body.includes('source_coverage_status,source_allocated_cents,source_unassigned_cents'));
    assert.ok(file.body.split('\r\n').some(r=>r.includes('source_coverage,')&&r.includes('"4000"')&&r.endsWith('"partial",65000,35000')));
    assert.ok(file.body.includes('sourceSealedAt'));assert.ok(file.body.includes(events.P9EC!.sha256));assert.ok(file.body.includes(events.P9EB!.sha256));
    assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);assert.equal((await f.get(url+saved.sha256,'counter')).statusCode,403);
    assert.equal((await f.get(url+saved.sha256,'source')).statusCode,404);
    assert.equal((await import('node:crypto')).createHash('sha256').update(file.rawPayload).digest('hex'),saved.result.csvSha256);
    const later=await f.saveManagement(events.activeTransfer!.action,events.activeTransfer!.data,saved);
    assert.ok(later.revision>saved.revision);assert.deepEqual((await f.get(url+saved.sha256)).rawPayload,file.rawPayload);
  }finally{await f.close();}
});
test('P9ET discloses missing gross attribution even when its unassigned balance is exactly zero',async()=>{
  const f=await managementFixture();try{
    const {head,action,data}=await seedManagementAdjustments(f,'P9ET',{withdrawGrossEvidence:true});
    const saved=await f.saveManagement(action,data,head),url=managementPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.csv?sha256='+saved.sha256;
    const file=await f.get(url);assert.equal(file.statusCode,200,file.body);
    const row=file.body.split('\r\n').find(r=>r.includes('source_coverage,')&&r.includes('"6100"'));
    assert.ok(row?.endsWith('"zero_without_gross_evidence",0,0'),row);
  }finally{await f.close();}
});

test('P9EU archives the approved JSON with original coverage, actors, policy editions and immutable adjusted amounts',async()=>{
  const f=await managementFixture();try{
    const {head,action,data,actor,events}=await seedManagementAdjustments(f,'P9EU');
    const saved=await f.saveManagement(action,data,head,actor);
    const url=managementPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.json?sha256=';
    const file=await f.get(url+saved.sha256);assert.equal(file.statusCode,200,file.body);
    assert.match(String(file.headers['content-type']),/application\/json/);const archived=file.json();
    assert.equal(archived.approvedBy,events.P9ES!.actor);assert.notEqual(archived.approvedBy,archived.preparedBy);
    assert.equal(archived.report.company.netIncomeCents,'16000');assert.equal(archived.report.source.coverage.incompleteAccounts,2);
    assert.equal(archived.report.reportingContext.definitionVersion,'roofus.management-statements.v1');
    assert.equal(archived.report.reportingContext.sourceSeal.sha256,events.P9DP!.data.seal.sha256);
    assert.equal(archived.packetSha256,events.P9ET!.result.packetSha256);assert.equal(archived.report.adjustments[0].decisions.length,2);
    assert.equal((await import('node:crypto')).createHash('sha256').update(file.rawPayload).digest('hex'),saved.result.jsonSha256);
    assert.equal((await f.get(url+'0'.repeat(64))).statusCode,409);
    assert.equal((await f.get(url+saved.sha256,'counter')).statusCode,403);assert.equal((await f.get(url+saved.sha256,'source')).statusCode,404);
  }finally{await f.close();}
});
import {verifyManagementRecovery} from './helpers/fixture-management-recovery.js';
test('P9EU preserves an unverified gross account separately from its zero net amount',async()=>{
  const f=await managementFixture();try{
    const {head,action,data}=await seedManagementAdjustments(f,'P9EU',{withdrawGrossEvidence:true});
    const saved=await f.saveManagement(action,data,head),url=managementPath+'/'+saved.workbookId+'/exports/'+saved.revision+'.json?sha256='+saved.sha256;
    const file=await f.get(url);assert.equal(file.statusCode,200,file.body);
    const source=file.json().report.source.coverage,account=source.rows.find((r:V)=>r.account==='6100');
    assert.equal(source.incompleteAccounts,3);assert.equal(account.coverage,'zero_without_gross_evidence');assert.equal(account.unassignedCents,'0');
  }finally{await f.close();}
});
test('P9EU physically restores both approved exports and exact command replay identity',verifyManagementRecovery);
