import assert from 'node:assert/strict';
import {groupPath,groupPin} from './group-reporting-fixture.js';
import {groupDocument} from './fixture-group-doc.js';
import {type GroupFixture} from './fixture-group-reporting.js';
import {type V} from '../../src/group-reporting/model.js';

export async function verifyBookValue(f:GroupFixture,seed:V,previous:V){
  let head=previous;
  const save=async(action:string,d:V,user='admin')=>head=await f.saveGroup(action,{reason:'Supported book-value management consolidation.',...d},head,user);
  await save('define_group_account',{code:'INV-HOLD',classification:'asset',label:'Investment in Texas Supply Subsidiary'});
  await save('map_source_account',{entityId:f.admin.entityId,localCode:'P-OWN',groupCode:'INV-HOLD'});
  const rows=[...seed.parentBalance.data.rows.map((r:V)=>r.code==='P-BANK'?{...r,debitCents:'50000'}:r),
    {code:'P-OWN',label:'Texas Supply investment at book value',debitCents:'200000',creditCents:'0'}];
  const doc=await groupDocument(f.db.pool,f.admin,'parent-investment', ['code,debit,credit',...rows.map((r:V)=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n'));
  const balance=await save('prepare_entity_balance',{...seed.parentBalance.data,sourceReference:'QB direct investment',rows,evidence:doc});
  const certification=await save('certify_entity_balance',{balance:groupPin(balance)},'reviewer');
  await save('share_entity_balance',{certification:groupPin(certification)});
  await save('check_completeness',{});await save('aggregate_balances',{});
  const journal=[{code:'INV-HOLD',label:'Remove parent investment',debitCents:'0',creditCents:'200000'},
    {code:'EQUITY',label:'Remove historical subsidiary equity',debitCents:'200000',creditCents:'0'}];
  const evidence=await groupDocument(f.db.pool,f.admin,'ownership-workpaper','book-value,200000\nsubsidiary-equity,200000\n');
  const proposal=await save('propose_adjustment',{label:'Consolidate TI investment at book value',rows:journal,evidence});
  const review=await save('approve_adjustment',{adjustment:groupPin(proposal)},'reviewer');
  const trial=await save('build_adjusted_group_trial',{});
  const sheet=await save('prepare_group_balance_sheet',{trial:groupPin(trial)}),income=await save('prepare_group_income_statement',{trial:groupPin(trial)});
  const close={trial:groupPin(trial),balanceSheet:groupPin(sheet),incomeStatement:groupPin(income),reason:'Own direct subsidiary at cost.'};
  assert.equal((await f.post('prepare_group_close',close,head)).statusCode,409);
  const basis={trial:groupPin(trial),subsidiaryId:f.source.entityId,treatment:'reviewed_book_value_elimination',
    investmentCode:'INV-HOLD',equityCode:'EQUITY',adjustment:groupPin(review),reason:'Compared the two balances and independently approved elimination.'};
  assert.equal((await f.post('assess_group_ownership',{...basis,adjustment:groupPin(seed.adjustmentReview)},head)).statusCode,409);
  const checked=await save('assess_group_ownership',basis);
  assert.equal(checked.result.bookValueCents,'200000');assert.equal(checked.result.adjustment.sha256,review.sha256);
  const prepared=await save('prepare_group_close',close),approved=await save('review_group_close',{prepared:groupPin(prepared),decision:'approve'},'reviewer');
  assert.equal(prepared.result.packet.ownership[0].assessment.sha256,checked.sha256);assert.equal(approved.result.packetSha256,prepared.result.packet.packetSha256);
  assert.equal(sheet.result.statement.assetsCents,'230000');assert.equal(sheet.result.statement.equityCents,'230000');
  const subsidiary=(await f.get(groupPath+'/'+seed.source.workbookId,'source')).json();
  assert.equal(subsidiary.history.find((e:V)=>e.sha256===seed.sourceBalance.sha256).data.rows.find((r:V)=>r.code==='S-CAP').creditCents,'200000');
  return {head:approved,parentRows:rows,review};
}
