import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {groupSeed} from '../../dist/tests/helpers/fixture-group-reporting.js';
import {act,base,choose,pin} from './group-reporting-driver.mjs';

// Keep $5,000 unrelated exposure in each control account. A capacity-only
// comparison would incorrectly accept both stale balances after reversing a wire.
export async function verifyBankReversal(f,user){
  const withOtherBalances=async(action,data,head,actor)=>{
    if(action!=='prepare_entity_balance')return f.saveGroup(action,data,head,actor);
    const extra={'P-AR':{debitCents:'1500000'},'P-SALES':{creditCents:'550000'},
      'S-AP':{creditCents:'1500000'},'S-COST':{debitCents:'520000'}};
    const rows=data.rows.map(row=>({...row,...extra[row.code]}));
    const entity=actor==='source'?f.source:f.admin;
    const evidence=await document(entity,'shared-control-account',rows);
    return f.saveGroup(action,{...data,rows,evidence},head,actor);
  };
  async function document(entity,reference,rows){
    const text=['code,debit_cents,credit_cents',...rows.map(r=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n');
    return groupDocument(f.db.pool,entity,reference,text);
  }
  const s=await groupSeed({...f,saveGroup:withOtherBalances},'P');
  const parent={key:'group',user:'admin',reviewer:'reviewer',entity:f.admin,peer:f.source,role:'seller',original:s.parentBalance};
  const sub={key:'source',user:'source',reviewer:'sourceReviewer',entity:f.source,peer:f.admin,role:'buyer',original:s.sourceBalance};
  const save=async(side,action,data,actor=side.user)=>s[side.key]=await f.saveGroup(action,data,s[side.key],actor);
  async function paper(side,name,amount){
    return groupDocument(f.db.pool,side.entity,name,['transaction,side,cents',name+','+side.role+','+amount].join('\n'));
  }
  async function publish(side,paid){
    const changes=side===parent?{'P-AR':{debitCents:'1400000'},'P-BANK':{debitCents:'350000'}}:
      {'S-AP':{creditCents:'1400000'},'S-BANK':{debitCents:'80000'}};
    const rows=side.original.data.rows.map(row=>paid?{...row,...changes[row.code]}:row);
    const evidence=await document(side.entity,paid?'after-posted-wire':'after-reversed-wire',rows);
    const balance=await save(side,'prepare_entity_balance',{...side.original.data,rows,evidence,sourceReference:paid?'Wire cleared in local book':'Wire reversed in local book',
      reason:'Publish the separately documented March trial balance.'});
    const cert=await save(side,'certify_entity_balance',{balance:pin(balance),reason:'Second controller compared the underlying local report.'},side.reviewer);
    await save(side,'share_entity_balance',{certification:pin(cert),reason:'Share the confirmed legal-entity balances.'});
  }
  async function aggregate(){
    await save(parent,'check_completeness',{reason:'Recheck both entity packages.'});
    await save(parent,'aggregate_balances',{reason:'Recalculate the gross report from the current releases.'});
  }
  async function trial(status=201){
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    await choose(user,s.group.workbookId);
    const result=await act(user,'build_adjusted_group_trial',{reason:'Reconcile the independently recorded wire against both legal-entity books.'},{status});
    if(status===201)s.group=result;
    return result;
  }
  for(const side of [parent,sub]){
    side.payment=await save(side,'record_settlement',{reference:'IC-10000',peerEntityId:side.peer.entityId,side:side.role,amountCents:'100000',
      settledOn:'2026-03-25',sourceReference:'ACH-REV-1',evidence:await paper(side,'wire-cleared','100000'),reason:'The bank initially cleared this wire.'});
    await publish(side,true);
  }
  await aggregate();
  const before=await trial();
  assert.equal(before.result.report.rows.find(r=>r.code==='G-AR').debitCents,'500000');
  for(const side of [parent,sub]){
    await save(side,'withdraw_settlement',{settlement:pin(side.payment),evidence:await paper(side,'wire-returned','-100000'),reason:'Bank returned the whole transfer.'});
  }
  await trial(409);
  await publish(parent,false);await aggregate();await trial(409);
  await publish(sub,false);await aggregate();
  const current=(await trial()).result.report;
  assert.equal(current.rows.find(r=>r.code==='G-AR').debitCents,'500000');
  assert.equal(current.rows.find(r=>r.code==='G-AP').creditCents,'500000');
  assert.equal(current.rows.find(r=>r.code==='G-AR').eliminationCreditCents,'1000000');

  // Correcting a work-order reference also cannot momentarily turn a known
  // internal service into apparent external activity in a group report.
  for(const [side,declaration] of [[parent,s.seller],[sub,s.buyer]]){
    side.withdrawal=await save(side,'withdraw_intercompany',{declaration:pin(declaration),reason:'Both controllers found the matched invoice had the wrong work order.'});
  }
  await trial(409);
  const replacementClaims=[];
  for(const [side,declaration] of [[parent,s.seller],[sub,s.buyer]]){
    const replacement=await save(side,'declare_intercompany',{...declaration.data,replacesWithdrawal:pin(side.withdrawal),reference:'IC-10000-CORRECTED',reason:'Replacement work order for the same legal-entity service.'});
    const inbox=(await f.get(base+'/inbox?limit=100')).json().items;
    const message=inbox.find(m=>m.kind==='intercompany_assertion'&&m.sourceEvent.sha256===replacement.sha256);
    replacementClaims.push({id:message.id,sha256:message.sha256});
  }
  const newMatch=await save(parent,'match_reciprocal',{seller:replacementClaims[0],buyer:replacementClaims[1],reason:'The two corrected work-order references match.'});
  await save(parent,'eliminate_reciprocal',{match:pin(newMatch),reason:'Remove outstanding receivable and payable for the corrected work order.'});
  await save(parent,'eliminate_service',{match:pin(newMatch),reason:'Remove the matched internal service under its corrected work order.'});
  const restored=(await trial()).result.report;
  assert.equal(restored.rows.find(r=>r.code==='G-REV').eliminationDebitCents,'1000000');
  assert.equal(restored.rows.find(r=>r.code==='G-AR').debitCents,'500000');
}
