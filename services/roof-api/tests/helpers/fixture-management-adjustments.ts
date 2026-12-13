import {managementPin,managementFixture} from './fixture-management.js';
import {seedManagement} from './fixture-management-path.js';
import type {V} from '../../src/management-statements/model.js';
type Fixture=Awaited<ReturnType<typeof managementFixture>>;
export async function seedManagementAdjustments(f:Fixture,phase:string,options:{withdrawGrossEvidence?:boolean}={}){
  let gross:V|undefined;
  const early=options.withdrawGrossEvidence?{...f,saveManagement:async(action:string,data:V,head?:V|null,user='admin')=>{
    const saved=await f.saveManagement(action,data,head,user);
    if(action==='assign_gross_activity')gross=saved;
    if(action==='withdraw_management_allocation'&&data.account==='6000'&&gross)
      return f.saveManagement(action,{account:'6100',allocation:managementPin(gross),reason:'Gross rebate file is awaiting verification.'},saved,user);
    return saved;
  }}:f;
  const source=await seedManagement(early,'through_EG');
  const events:Record<string,V>=source.events;
  let head:V=source.head!;
  const reason='February service and installation work-order review.';
  const ref=(suffix:string)=>managementPin(events['P9'+suffix]!);
  const transfer=(amount:string)=>({analysis:ref('EH'),account:'5000',fromCenter:'SERVICE',toCenter:'INSTALL',
    transferCents:amount,reference:'Signed February installation labor allocation.',reason});
  const steps=[
    ['EH','open_management_analysis'],['EI','propose_management_adjustment'],['EJ','withdraw_management_adjustment'],
    ['EK','decide_management_adjustment'],['EL','request_management_reversal'],['EM','build_adjusted_centers'],
    ['EN','rollup_adjusted_dimensions'],['EO','reconcile_management_adjustments'],['EP','trace_management_movement'],
    ['EQ','write_management_commentary'],['ER','prepare_management_packet'],['ES','approve_management_packet'],
    ['ET','export_management_csv'],['EU','archive_management_packet']
  ] as const;
  for(const [suffix,action] of steps){
    let data:V={reason};const actor=suffix==='EK'||suffix==='ES'?'reviewer':'admin';
    switch(suffix){
      case 'EH':Object.assign(data,{statement:ref('EG'),label:'February operations analysis'});break;
      case 'EI':data=transfer('1000');break;
      case 'EJ':data.proposal=ref('EI');break;
      case 'EK':
        head=await f.saveManagement('propose_management_adjustment',transfer('1000'),head);
        events.pendingTransfer=head;Object.assign(data,{proposal:managementPin(head),decision:'approve'});break;
      case 'EL':Object.assign(data,{original:ref('EK'),reference:'February supervisor correction slip.'});break;
      case 'EM':
        head=await f.saveManagement('decide_management_adjustment',{proposal:ref('EL'),decision:'approve',reason},head,'reviewer');
        events.reversalApproval=head;
        head=await f.saveManagement('propose_management_adjustment',transfer('2500'),head);
        events.activeTransfer=head;
        head=await f.saveManagement('decide_management_adjustment',{proposal:managementPin(head),decision:'approve',reason},head,'reviewer');
        events.activeApproval=head;data.analysis=ref('EH');break;
      case 'EN':data.centers=ref('EM');break;
      case 'EO':data.rollup=ref('EN');break;
      case 'EP':Object.assign(data,{reconciliation:ref('EO'),decision:ref('EK')});break;
      case 'EQ':Object.assign(data,{reconciliation:ref('EO'),commentary:'=February labor was corrected after the signed supervisor review.'});break;
      case 'ER':data.commentary=ref('EQ');break;
      case 'ES':data.packet=ref('ER');break;
      case 'ET':case 'EU':data.approval=ref('ES');break;
    }
    const label='P9'+suffix;
    if(phase===label)return {head,action,data,actor,events};
    head=await f.saveManagement(action,data,head,actor);events[label]=head;
  }
  throw Error('Unknown management adjustments fixture phase '+phase);
}
