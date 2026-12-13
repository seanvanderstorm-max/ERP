import type {SectionEvent,Values} from './forms.js';

const parents:Record<string,string>={
  warranty_remedy:'decision',claim_evidence_delivery:'request',claim_corrective_plan:'investigation',
  claim_work_verification:'plan',claim_appeal:'decision',appeal_update:'appeal',remedy_verification:'remedy'
};
const direct=new Set(['coverage_response','claim_evidence_request','cause_investigation','exclusion_review','claim_follow_up','claim_closeout']);
export function warrantyClaimId(kind:string,values:Values,byId:Map<string,SectionEvent>):string|undefined{
  if(direct.has(kind))return String(values.claim);
  const field=parents[kind],parent=field&&byId.get(String(values[field]));
  return parent?warrantyClaimId(parent.kind,parent.values,byId):undefined;
}
export const clauseKey=(e:SectionEvent)=>String(e.values.clause).normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
export function currentExclusions(events:SectionEvent[]){
  return [...new Map(events.filter(e=>e.kind==='exclusion_review').map(e=>[clauseKey(e),e])).values()];
}
export function currentWarrantyDateProblem(kind:string,values:Values,events:SectionEvent[]){
  const rules:Record<string,[string,string,string?]>={
    coverage_start_evidence:['coverage','reviewedOn','trigger'],exclusion_review:['claim','reviewedOn','clause'],
    cause_investigation:['claim','investigatedOn'],claim_work_verification:['plan','reviewedOn']
  };
  const rule=rules[kind];
  if(!rule)return;
  const [parent,date,category]=rule;
  const norm=(s:unknown)=>String(s).normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
  const last=events.findLast(e=>e.kind===kind&&e.values[parent]===values[parent]&&(!category||norm(e.values[category])===norm(values[category])));
  if(last&&String(values[date])<String(last.values[date]))return 'The date precedes the current review of this warranty item.';
}
export function retirementWarrantyProblem(values:Values,history:SectionEvent[],openLegacyClaim:boolean){
  const index=new Map(history.map(e=>[e.id,e]));
  const latestRequirement=new Map<string,SectionEvent>(),latestCondition=new Map<string,SectionEvent>();
  const explicitClaims=new Set<string>(),closed=new Set<string>(),confirmed=new Set<string>();
  for(const e of history){
    if(e.kind==='registration_requirement')latestRequirement.set(String(e.values.coverage),e);
    if(e.kind==='coverage_start_evidence')latestCondition.set(String(e.values.coverage)+'|'+String(e.values.trigger),e);
    if(e.kind==='registration_reply'&&e.values.status==='Confirmed registered'){
      const attempt=index.get(String(e.values.submission));
      const application=attempt?.kind==='registration_application'?attempt:index.get(String(attempt?.values.application));
      const requirement=index.get(String(application?.values.requirement));
      if(requirement)confirmed.add(String(requirement.values.coverage));
    }
    if(e.kind==='claim_closeout'){
      if(e.values.state==='Close')closed.add(String(e.values.claim));else closed.delete(String(e.values.claim));
    }
    if(!['coverage_response','warranty_remedy'].includes(e.kind)){
      const claim=warrantyClaimId(e.kind,e.values,index);if(claim)explicitClaims.add(claim);
    }
  }
  const unresolved=openLegacyClaim||[...explicitClaims].some(id=>!closed.has(id))||
    [...latestRequirement].some(([id,e])=>e.values.requirement!=='Not required'&&!confirmed.has(id))||
    [...latestCondition.values()].some(e=>e.values.result!=='Documented');
  if(!values.warrantyDisposition){
    if(openLegacyClaim)return 'Resolve outstanding provider claim decisions or document an accepted transfer or authorized withdrawal before retiring the section.';
    if(unresolved)return 'Resolve the open warranty work or document its accepted transfer or authorized withdrawal before retiring the section.';
    if(['warrantyEffectiveOn','warrantyAuthority','warrantyEvidence','warrantyDestination','warrantyReason'].some(k=>values[k]))
      return 'Select the warranty transfer or withdrawal for the supplied evidence.';
    return;
  }
  if(!values.warrantyEffectiveOn||String(values.warrantyEffectiveOn)>String(values.retiredOn)||!values.warrantyAuthority||!values.warrantyEvidence||!values.warrantyReason)
    return 'Record the dated authorization or accepted transfer, named responsible person, evidence and reason on or before retirement.';
  if(values.warrantyDisposition==='Accepted transfer'&&!values.warrantyDestination)return 'Record the receiving desk and case reference for the accepted transfer.';
  if(values.warrantyDisposition==='Authorized withdrawal'&&values.warrantyDestination)return 'Record a receiving desk and case only for a transfer.';
  const dateFields=['reviewedOn','submittedOn','receivedOn','requestedOn','deliveredOn','investigatedOn','plannedOn','contactedOn','verifiedOn','recordedOn','respondedOn'];
  if(history.some(e=>(e.kind.startsWith('registration_')||e.kind==='coverage_start_evidence'||e.kind==='coverage_claim'||warrantyClaimId(e.kind,e.values,index))&&
    dateFields.some(key=>e.values[key]&&String(e.values[key])>String(values.warrantyEffectiveOn))))
    return 'The retirement disposition predates the latest warranty activity.';
}
export function claimClosureProblem(history:SectionEvent[],claim:string,decision:SectionEvent,recordedOn:string){
  const index=new Map(history.map(e=>[e.id,e]));
  const events=history.filter(e=>warrantyClaimId(e.kind,e.values,index)===claim);
  const dateKeys=['investigatedOn','contactedOn','reviewedOn','requestedOn','deliveredOn','receivedOn','verifiedOn','recordedOn','plannedOn','submittedOn','respondedOn'];
  if(events.some(e=>dateKeys.some(key=>e.values[key]&&String(e.values[key])>recordedOn)))
    return 'The closeout date precedes recorded claim activity.';
  const requests=events.filter(e=>e.kind==='claim_evidence_request');
  if(requests.some(r=>events.findLast(e=>e.kind==='claim_evidence_delivery'&&e.values.request===r.id)?.values.result!=='Complete'))
    return 'Complete each outstanding evidence request before closing the file.';
  if(currentExclusions(events).some(e=>['Potential exclusion','Needs clarification'].includes(String(e.values.result))))
    return 'Resolve the open clause reviews before closing the claim.';
  if(events.filter(e=>e.kind==='claim_appeal').some(a=>!['Decision issued','Withdrawn'].includes(String(events.findLast(e=>e.kind==='appeal_update'&&e.values.appeal===a.id)?.values.status))))
    return 'Resolve the recorded appeals before closing the claim.';
  const followup=events.findLast(e=>e.kind==='claim_follow_up');
  if(followup&&followup.values.status!=='Follow-up complete')return 'Complete the current claim follow-up before closeout.';
  const plan=events.findLast(e=>e.kind==='claim_corrective_plan');
  if(plan){
    const confirmation=events.findLast(e=>e.kind==='claim_work_verification'&&e.values.plan===plan.id);
    const field=confirmation&&index.get(String(confirmation.values.verification));
    if(plan.values.investigation!==events.findLast(e=>e.kind==='cause_investigation')?.id||
      !field||confirmation?.values.result!=='Met'||history.findLast(e=>e.kind==='repair_verification'&&e.values.repair===field.values.repair)?.id!==field.id)
      return 'Verify the current corrective plan against the current field record.';
  }
  if(decision.values.decision!=='Denied'){
    const remedies=events.filter(e=>e.kind==='warranty_remedy'&&e.values.decision===decision.id);
    if(!remedies.length||remedies.some(r=>events.findLast(e=>e.kind==='remedy_verification'&&e.values.remedy===r.id)?.values.result!=='Fulfilled'))
      return 'Verify each receipt against the current provider-authorized remedy.';
  }
}
