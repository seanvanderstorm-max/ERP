import {comparativeFixture,comparativePin} from './fixture-comparative.js';
import {createBudgetActualSeal} from './fixture-budget-seal.js';
import type {V} from '../../src/comparative-statements/model.js';
export const cmpReason='Tie the company reporting workpaper to both reviewed monthly closes.';
export function comparativeBalances(side:'prior'|'current'){
  const data=[
    ['1000','Cash','asset','100000','131000'],[side==='prior'?'1100':'1110','Trade receivables','asset','20000','26000'],
    ['1500','Equipment','asset','40000','53000'],['2000','Trade payables','liability','25000','28000'],
    ['2400','Equipment loan','liability','45000','50000'],['3000','Owners’ equity','equity','60000','94000'],
    ['4000','Roofing revenue','income','60000','75000'],['5000','Direct costs','cost_of_sales','20000','25000'],['6000','Office expenses','expense','10000','12000']];
  return data.map(row=>{
    const [code,label,classification,prior,current]=row as [string,string,string,string,string];
    const value=side==='prior'?prior:current,debit=['asset','cost_of_sales','expense'].includes(classification);
    return {code,label,classification,debitCents:debit?value:'0',creditCents:debit?'0':value};
  });
}
export function seedComparisonClose(f:Awaited<ReturnType<typeof comparativeFixture>>,side:'prior'|'current',zero=false){
  return createBudgetActualSeal(f,f.admin,f.reviewer,{month:side==='prior'?'2026-01':'2026-02',balances:zero?[]:comparativeBalances(side)});
}
export async function seedComparison(f:Awaited<ReturnType<typeof comparativeFixture>>,until:string){
  const events:Record<string,V>={},stages:Record<string,string>={
    CH:'create_comparison',CI:'attach_prior_close',CJ:'attach_current_close',CK:'compare_chart_coverage',CL:'map_renamed_account',
    CM:'validate_classifications',CN:'compare_income',CO:'compare_balance_sheets',CP:'calculate_variances',CQ:'set_materiality',
    CR:'list_material_exceptions',CS:'explain_variance',CT:'review_variance',CU:'trace_account',CV:'designate_cash',
    CW:'classify_movement',CX:'record_noncash_pair',CY:'review_cash_basis',CZ:'freeze_comparison_basis'};
  let head:V|null=null;
  for(const [suffix,action] of Object.entries(stages)){
    const phase='P9'+suffix,actor=suffix==='CY'||suffix==='CT'?'reviewer':'admin';
    let data:V={};
    switch(suffix){
      case 'CH':data={title:'Roofing monthly comparison',currentMonth:'2026-02'};break;
      case 'CI':case 'CJ':data={seal:(await seedComparisonClose(f,suffix==='CI'?'prior':'current')).groupPin};break;
      case 'CL':data={priorCode:'1100',currentCode:'1110'};break;
      case 'CQ':data={amountCents:'32000',basisPoints:'0'};break;
      case 'CS':data={code:'3000',explanation:'Prior earnings carried into equity alongside a documented owner contribution.'};break;
      case 'CT':data={explanation:comparativePin(events.P9CS!),decision:'approve'};break;
      case 'CU':data={code:'1110'};break;
      case 'CV':data={code:'1000',designation:'cash'};break;
      case 'CW':data={code:'1110',treatment:'single_activity',bucket:'operating',sourceReference:'Customer receivables ledger for February.'};break;
      case 'CX':data={fromCode:'2400',toCode:'1500',amountCents:'5000'};break;
      case 'CZ':data={review:comparativePin(events.P9CY!)};break;
    }
    data={...data,reason:cmpReason};
    if(until===phase)return {head,events,data,actor,action};
    head=await f.saveComparison(action,data,head,actor);events[phase]=head;
    if(suffix==='CW'){
      for(const [code,bucket] of [['1500','investing'],['2000','operating'],['2400','financing'],['3000','equity']])
        head=await f.saveComparison(action,{code,bucket,treatment:'single_activity',sourceReference:'February supported classification of '+code+'.',reason:cmpReason},head);
    }
  }
  if(until==='through_CZ')return {head:head!,events,data:{},actor:'admin',action:''};
  throw Error('Unknown comparative stage '+until);
}
