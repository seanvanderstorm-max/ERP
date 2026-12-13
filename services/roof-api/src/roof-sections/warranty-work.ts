import type {SectionEvent} from './forms.js';
import type {ProgramWork} from './program-work.js';
import {clauseKey,warrantyClaimId} from './warranty-claims.js';

export const warrantyWorkKinds={
  registration_review:'Clarify registration requirement',registration_due:'File registration',registration_response:'Check registration response',
  registration_correction:'Correct returned registration',start_condition:'Resolve start condition',claim_response:'Follow up with provider',
  exclusion_review:'Resolve a warranty clause',evidence_request:'Fulfill requested evidence',evidence_details:'Itemize provider evidence request',
  corrective_work:'Complete corrective work',plan_verification:'Verify corrected work',claim_follow_up:'Complete assigned claim follow-up',
  appeal_follow_up:'Follow up on appeal',remedy_due:'Trace the authorized remedy',remedy_verification:'Verify remedy received',claim_closeout:'Review claim closeout'
};
type Entry=SectionEvent;
const str=(v:unknown):string|null=>typeof v==='string'&&v.trim()?v:null;
const byParent=(events:Entry[],kind:string,key:string)=>new Map(events.filter(e=>e.kind===kind).map(e=>[String(e.values[key]),e]));

export function projectWarranty(history:Entry[],_asOf:string):ProgramWork[]{
  if(history.some(e=>e.kind==='retire'))return [];
  const rows:ProgramWork[]=[],index=new Map(history.map(e=>[e.id,e]));
  const add=(root:Entry,source:Entry,kind:keyof typeof warrantyWorkKinds,summary:string,due:unknown=null,owner:unknown=null)=>{
    rows.push({id:root.id,source,kind,summary,dueOn:str(due),owner:str(owner)});
  };
  const coverages=history.filter(e=>e.kind==='coverage_record'),claims=history.filter(e=>e.kind==='coverage_claim');
  const byCoverage=new Map<string,Entry[]>(),byClaim=new Map<string,Entry[]>();
  const collect=(m:Map<string,Entry[]>,key:string|undefined,e:Entry)=>{
    if(!key)return;
    const events=m.get(key);if(events)events.push(e);else m.set(key,[e]);
  };
  const registrationParent:Record<string,string>={registration_application:'requirement',registration_reply:'submission',registration_resubmission:'application'};
  const registrationCover=new Map<string,string>();
  for(const e of history){
    let coverage:string|undefined;
    if(e.kind==='registration_requirement'||e.kind==='coverage_start_evidence')coverage=String(e.values.coverage);
    else if(registrationParent[e.kind])coverage=registrationCover.get(String(e.values[registrationParent[e.kind]!]));
    if(coverage)registrationCover.set(e.id,coverage);
    collect(byCoverage,coverage,e);
    collect(byClaim,warrantyClaimId(e.kind,e.values,index),e);
  }
  for(const c of coverages){
    const events=byCoverage.get(c.id)??[],requirements=events.filter(e=>e.kind==='registration_requirement');
    const current=requirements.at(-1),root=requirements[0]??c;
    const filing=events.findLast(e=>['registration_application','registration_resubmission'].includes(e.kind));
    const supersededFiling=filing&&current?.values.requirement==='Not required'&&current.revision>filing.revision;
    if(filing&&!supersededFiling){
      const reply=events.findLast(e=>e.kind==='registration_reply'&&e.values.submission===filing.id);
      if(reply?.values.status==='Returned for correction')add(root,reply,'registration_correction',String(reply.values.detail),reply.values.dueOn,reply.values.owner);
      else if(reply?.values.status!=='Confirmed registered')add(root,reply??filing,'registration_response','Check the provider response for '+String(filing.values.reference)+'.',
        reply?.values.dueOn,reply?.values.owner??current?.values.owner);
    }else if(current?.values.requirement==='Required'){
      add(root,current,'registration_due','File registration for '+String(c.values.reference)+'.',current.values.dueOn,current.values.owner);
    }else if(!current||current.values.requirement==='Undetermined'){
      add(root,current??c,'registration_review','Confirm the registration requirement for '+String(c.values.reference)+'.',null,current?.values.owner);
    }
    const starts=new Map<string,{root:Entry;latest:Entry}>();
    for(const e of events.filter(e=>e.kind==='coverage_start_evidence')){
      const k=String(e.values.trigger);starts.set(k,{root:starts.get(k)?.root??e,latest:e});
    }
    for(const {root:first,latest:e} of starts.values())if(e.values.result!=='Documented')
      add(first,e,'start_condition',String(e.values.basis),e.values.dueOn,e.values.owner);
  }
  const fieldChecks=byParent(history,'repair_verification','repair');
  for(const claim of claims){
    const events=byClaim.get(claim.id)??[],close=events.findLast(e=>e.kind==='claim_closeout');
    if(close?.values.state==='Close')continue;
    const before=rows.length,decision=events.findLast(e=>e.kind==='coverage_response');
    const requests=events.filter(e=>e.kind==='claim_evidence_request'),deliveries=byParent(events,'claim_evidence_delivery','request');
    for(const request of requests){
      const latest=deliveries.get(request.id);
      if(latest?.values.result==='Complete')continue;
      const e=latest??request;add(request,e,'evidence_request',String(latest?.values.remaining??request.values.description),e.values.dueOn,e.values.owner);
    }
    const clauses=new Map<string,{first:Entry;last:Entry}>();
    for(const e of events.filter(e=>e.kind==='exclusion_review')){
      const k=clauseKey(e);clauses.set(k,{first:clauses.get(k)?.first??e,last:e});
    }
    for(const {first,last} of clauses.values())if(['Potential exclusion','Needs clarification'].includes(String(last.values.result)))
      add(first,last,'exclusion_review',String(last.values.clause)+' — '+String(last.values.basis),last.values.dueOn,last.values.owner);
    const followups=events.filter(e=>e.kind==='claim_follow_up'),follow=followups.at(-1);
    if(follow&&follow.values.status!=='Follow-up complete')add(followups[0]!,follow,'claim_follow_up',String(follow.values.detail),follow.values.dueOn,follow.values.owner);
    const plans=events.filter(e=>e.kind==='claim_corrective_plan'),plan=plans.at(-1);
    if(plan){
      const verification=events.findLast(e=>e.kind==='claim_work_verification'&&e.values.plan===plan.id);
      const field=verification&&index.get(String(verification.values.verification));
      const currentPlan=events.findLast(e=>e.kind==='cause_investigation')?.id===plan.values.investigation;
      if(!currentPlan||!verification||verification.values.result!=='Met'||!field||fieldChecks.get(String(field.values.repair))?.id!==field.id){
        const e=verification??plan;add(plans[0]!,e,verification?'plan_verification':'corrective_work',
          !currentPlan?'Review the corrective plan against the latest investigation.':String(verification?.values.basis??plan.values.work),e.values.dueOn??plan.values.dueOn,e.values.owner??plan.values.owner);
      }
    }
    const appeals=events.filter(e=>e.kind==='claim_appeal'),updates=byParent(events,'appeal_update','appeal');
    for(const appeal of appeals){
      const update=updates.get(appeal.id);if(update&&['Decision issued','Withdrawn'].includes(String(update.values.status)))continue;
      const e=update??appeal;add(appeal,e,'appeal_follow_up',String(update?.values.detail??appeal.values.grounds),e.values.dueOn,e.values.owner);
    }
    const status=decision?.values.decision,terminal=['Accepted','Partially accepted','Denied'].includes(String(status));
    if(!decision||!terminal){
      if(status==='Evidence requested'&&!requests.some(e=>e.values.response===decision!.id)){
        add(claim,decision!,'evidence_details','Record the items requested by the warranty provider.',decision!.values.dueOn,decision!.values.owner);
      }else if(rows.length===before){
        add(claim,decision??claim,'claim_response','Follow up on warranty claim '+String(claim.values.reference)+'.',decision?.values.dueOn,decision?.values.owner);
      }
      continue;
    }
    if(status!=='Denied'){
      const receipts=events.filter(e=>e.kind==='warranty_remedy'&&e.values.decision===decision.id),checks=byParent(events,'remedy_verification','remedy');
      if(!receipts.length){add(claim,decision,'remedy_due','Trace the remedy authorized in '+String(decision.values.source)+'.');continue;}
      for(const receipt of receipts){
        const review=checks.get(receipt.id);if(review?.values.result==='Fulfilled')continue;
        const e=review??receipt;add(receipt,e,'remedy_verification',String(e.values.detail),e.values.dueOn,e.values.owner);
      }
    }
    if(rows.length===before)add(claim,close??decision,'claim_closeout','Review final documentation for claim '+String(claim.values.reference)+'.',close?.values.dueOn,close?.values.owner);
  }
  return rows;
}
