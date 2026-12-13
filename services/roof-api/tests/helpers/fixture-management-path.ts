import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {RequestContext} from '../../src/auth/context.js';
import type {V} from '../../src/management-statements/model.js';
import {writeBudget} from '../../src/operating-budgets/service.js';
import {createBudgetActualSeal} from './fixture-budget-seal.js';
import {seedBudgetThrough} from './fixture-budget-path.js';
import {managementPin} from './fixture-management.js';
export const mReason='Reconcile the independently closed roofing company workpaper.';
export type ManagementSeed={pool:Pool;admin:RequestContext;reviewer:RequestContext;saveManagement:(action:string,data:V,head?:V|null,user?:string)=>Promise<V>};
export function managementClose(f:ManagementSeed,period='2026-02',zero=false){
  const rows=[['1000','Bank cash','asset','16000','0'],['4000','Roofing revenue','income','0','100000'],['5000','Field costs','cost_of_sales','60000','0'],
    ['6000','Office overhead','expense','24000','0'],['6100','Service adjustment','expense','0','0']];
  return createBudgetActualSeal(f,f.admin,f.reviewer,{month:period,balances:zero?[]:rows.map(r=>({
    code:r[0]!,label:r[1]!,classification:r[2]!,debitCents:r[3]!,creditCents:r[4]!,
  }))});
}
export async function managementBudgetAllocation(f:ManagementSeed,seal:V){
  async function save(action:string,data:V,head?:V|null,user='admin'){
    const ctx=user==='reviewer'?f.reviewer:f.admin;
    const r=await writeBudget(f.pool,ctx,{action,data,...(head?{workbook:managementPin(head)}:{})},randomUUID());
    return r.event as V;
  }
  const budget=await seedBudgetThrough('P9BT',{branchId:f.admin.branchIds[0]!,save});
  const attached=await save('attach_sealed_actuals',{month:'2026-02',seal,reason:mReason},budget.head);
  return save('attribute_actuals',{month:'2026-02',account:'4000',distribution:[{branch:f.admin.branchIds[0],department:'SERVICE',amountCents:'65000'}],
    reference:'Invoice allocation register for February service jobs.',reason:mReason},attached);
}
export async function seedManagement(f:ManagementSeed,until:string){
  const events:Record<string,V>={},stages:Record<string,string>={DO:'open_management_month',DP:'attach_management_close',
    DQ:'include_management_branch',DR:'define_management_department',DS:'register_cost_center',DT:'inspect_management_chart',
    DU:'assign_direct_costs',DV:'assign_gross_activity',DW:'reuse_budget_attribution',DX:'review_unassigned_balances',
    DY:'define_shared_weights',DZ:'allocate_shared_balance',EA:'withdraw_management_allocation',EB:'submit_management_basis',
    EC:'review_management_basis',ED:'prepare_branch_income',EE:'prepare_department_income',EF:'prepare_cost_center_income',EG:'reconcile_management_views'};
  let head:V|null=null;
  for(const [suffix,action] of Object.entries(stages)){
    const phase='P9'+suffix,actor=suffix==='EC'?'reviewer':'admin';
    let data:V={};
    switch(suffix){
      case 'DO':data={title:'February management results',month:'2026-02'};break;
      case 'DP':data={seal:(await managementClose(f)).groupPin};break;
      case 'DQ':data={branchId:f.admin.branchIds[0]};break;
      case 'DR':data={code:'SERVICE',label:'Roof service'};break;
      case 'DS':data={code:'SERVICE',label:'Roof service center',branchId:f.admin.branchIds[0],department:'SERVICE'};break;
      case 'DU':data={account:'6000',allocations:[{center:'SERVICE',amountCents:'8000'},{center:'INSTALL',amountCents:'6000'}],reference:'Office cost evidence by department.'};break;
      case 'DV':data={account:'6100',grossRows:[{center:'SERVICE',amountCents:'400',reference:'Service surcharge'},{center:'INSTALL',amountCents:'-400',reference:'Installation rebate'}],reference:'Documented offsetting activity.'};break;
      case 'DW':data={attribution:managementPin(await managementBudgetAllocation(f,events.P9DP!.data.seal))};break;
      case 'DY':data={code:'SQUARES',label:'Installed roof squares',weights:[{center:'SERVICE',weight:'1'},{center:'INSTALL',weight:'2'}],reference:'Installed squares confirmed by production.'};break;
      case 'DZ':data={account:'5000',weights:managementPin(events.P9DY!),reference:'Allocate shared direct cost by recorded roof squares.'};break;
      case 'EA':data={account:'6000',allocation:managementPin(events.P9DU!)};break;
      case 'EC':data={submission:managementPin(events.P9EB!),decision:'approve'};break;
      case 'ED':case 'EE':case 'EF':data={approval:managementPin(events.P9EC!)};break;
      case 'EG':data={branch:managementPin(events.P9ED!),department:managementPin(events.P9EE!),center:managementPin(events.P9EF!)};break;
    }
    data={...data,reason:mReason};
    if(until===phase)return {head,events,data,actor,action};
    head=await f.saveManagement(action,data,head,actor);events[phase]=head;
    if(suffix==='DR')head=await f.saveManagement(action,{code:'INSTALL',label:'Roof installation',reason:mReason},head);
    if(suffix==='DS')head=await f.saveManagement(action,{code:'INSTALL',label:'Installation center',branchId:f.admin.branchIds[0],department:'INSTALL',reason:mReason},head);
  }
  if(until==='through_EG')return {head:head!,events,data:{},actor:'admin',action:''};
  throw Error('Unknown management fixture step '+until);
}
