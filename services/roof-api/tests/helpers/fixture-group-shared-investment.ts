import assert from 'node:assert/strict';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import {withScope} from '../../src/db/scope.js';
import type {V} from '../../src/group-reporting/model.js';
import {groupDocument} from './fixture-group-doc.js';
import type {GroupFixture} from './fixture-group-reporting.js';
import {groupPath,groupPin} from './group-reporting-fixture.js';

export async function verifySharedInvestment(f:GroupFixture,seed:V,first:{head:V;parentRows:V[];review:V}){
  const yard={...f.admin,entityId:'10000000-0000-4000-8000-000000000017',branchIds:['10000000-0000-4000-8000-000000000018']};
  await withScope(f.db.owner,yard,async c=>{
    await c.query('INSERT INTO roof_ops.legal_entity(tenant_id,id,code,name) VALUES($1,$2,$3,$4) ON CONFLICT (tenant_id,id) DO NOTHING',[yard.tenantId,yard.entityId,'YARD','Texas Yard']);
    await c.query('INSERT INTO roof_ops.branch(tenant_id,entity_id,id,code,name) VALUES($1,$2,$3,$4,$5) ON CONFLICT (tenant_id,entity_id,id) DO NOTHING',[yard.tenantId,yard.entityId,yard.branchIds[0],'SOUTH','South yard']);
  });
  for(const who of ['yard','yardReviewer']){
    const {id}=await provisionMembership(f.db.owner,{issuer:'https://synthetic.invalid',subject:'group-'+who,
      tenantId:yard.tenantId,entityId:yard.entityId,branchIds:yard.branchIds,grants:[...operatingGrants],operator:'group-test',reason:'Isolated third entity controller'});
    f.users[who]={...yard,subject:id};
  }
  const reason='Compare the two separately held investments to one parent control account.';
  let head=first.head;
  const save=async(action:string,data:V,user='admin')=>head=await f.saveGroup(action,{reason,...data},head,user);
  await save('invite_entity',{entityId:yard.entityId,legalName:'Texas Yard',ownershipBps:'10000'});
  const invite=(await f.get(groupPath+'/inbox','yardReviewer')).json().items.find((m:V)=>m.kind==='invitation'&&m.fromWorkbookId===head.workbookId);
  let yardBook=await f.saveGroup('accept_group_invitation',{invitation:{id:invite.id,sha256:invite.sha256},reason},null,'yardReviewer');
  await save('map_source_account',{entityId:yard.entityId,localCode:'CASH',groupCode:'CASH'});
  await save('map_source_account',{entityId:yard.entityId,localCode:'CAP',groupCode:'EQUITY'});
  const parentRows=first.parentRows.map(row=>row.code==='P-BANK'?{...row,debitCents:'0'}:row.code==='P-OWN'?{...row,debitCents:'250000'}:row);
  const yardRows=[{code:'CASH',label:'Cash',debitCents:'50000',creditCents:'0'},{code:'CAP',label:'Paid-in capital',debitCents:'0',creditCents:'50000'}];
  const sourceData=async(who:string,rows:V[],label:string)=>{
    const evidence=await groupDocument(f.db.pool,f.users[who]!,label,['code,debit,credit',...rows.map(r=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n'));
    return {legalName:who==='yard'?'Texas Yard':'Texas Roofing Parent',sourceReference:label,sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',
      basis:'accrual',evidenceKind:'private_document',rows,evidence,reason};
  };
  const parentBalance=await save('prepare_entity_balance',await sourceData('admin',parentRows,'shared-investment'));
  const parentCert=await save('certify_entity_balance',{balance:groupPin(parentBalance)},'reviewer');
  await save('share_entity_balance',{certification:groupPin(parentCert)});
  yardBook=await f.saveGroup('prepare_entity_balance',await sourceData('yard',yardRows,'yard-capital'),yardBook,'yard');
  const yardCert=await f.saveGroup('certify_entity_balance',{balance:groupPin(yardBook),reason},yardBook,'yardReviewer');
  await f.saveGroup('share_entity_balance',{certification:groupPin(yardCert),reason},yardCert,'yard');
  await save('check_completeness',{});await save('aggregate_balances',{});
  const evidence=await groupDocument(f.db.pool,f.admin,'yard-investment','investment at book value,50000\nsubsidiary paid-in capital,50000');
  const proposal=await save('propose_adjustment',{label:'Eliminate Texas Yard paid-in capital',evidence,rows:[
    {code:'INV-HOLD',label:'Parent investment control',debitCents:'0',creditCents:'50000'},
    {code:'EQUITY',label:'Yard capital',debitCents:'50000',creditCents:'0'}]});
  const review=await save('approve_adjustment',{adjustment:groupPin(proposal)},'reviewer');
  const trial=await save('build_adjusted_group_trial',{});
  const sheet=await save('prepare_group_balance_sheet',{trial:groupPin(trial)}),income=await save('prepare_group_income_statement',{trial:groupPin(trial)});
  const close={trial:groupPin(trial),balanceSheet:groupPin(sheet),incomeStatement:groupPin(income),reason};
  const basis={trial:groupPin(trial),treatment:'reviewed_book_value_elimination',investmentCode:'INV-HOLD',equityCode:'EQUITY'};
  await save('assess_group_ownership',{...basis,subsidiaryId:f.source.entityId,adjustment:groupPin(first.review)});
  await save('assess_group_ownership',{trial:groupPin(trial),subsidiaryId:yard.entityId,treatment:'no_book_investment'});
  const incomplete=await f.post('prepare_group_close',close,head);
  assert.equal(incomplete.statusCode,409);assert.match(incomplete.body,/entire parent investment account/i);
  await save('assess_group_ownership',{...basis,subsidiaryId:yard.entityId,adjustment:groupPin(review)});
  const prepared=await save('prepare_group_close',close);
  await save('review_group_close',{prepared:groupPin(prepared),decision:'approve'},'reviewer');
  assert.deepEqual(prepared.result.packet.ownership.map((o:V)=>o.bookValueCents).sort(),['200000','50000']);
  assert.equal(prepared.result.packet.assetsCents,'230000');assert.equal(prepared.result.packet.equityCents,'230000');
  assert.equal((await f.get(groupPath+'/'+yardBook.workbookId,'source')).statusCode,404);
  assert.equal((await f.get(groupPath+'/'+seed.source.workbookId,'yard')).statusCode,404);
}
