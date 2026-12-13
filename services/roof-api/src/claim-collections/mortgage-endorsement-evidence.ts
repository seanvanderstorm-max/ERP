import {bad,evidence as documentEvidence,headPin,id,sha,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {caseConflict} from './mortgage-errors.js';
import {payeeKey,sourceDay} from './mortgage-endorsements.js';

export const isEndorsementEvidence=(action:string)=>action==='record_endorsement'||action==='retract_endorsement';
export function collectionEvidence(p:V):V{
  if(p?.kind!=='external_reference')return documentEvidence(p);
  exact(p,['kind','reference','sha256'],['kind','reference']);
  if(p.sha256!==undefined&&p.sha256!==null&&!sha(p.sha256))return bad('Use the recorded file checksum or leave it unspecified.');
  return {kind:'external_reference',reference:wording(p.reference,200,'the retained evidence reference'),sha256:p.sha256??null};
}
export function endorsementInput(p:V):V{
  const keys=['action','expectedRevision','expectedSha256','payeeId'],recording=p.action==='record_endorsement';
  exact(p,[...keys,...(recording?['requirementSha256','signerName','signerCapacity','endorsementDate','evidence']:['endorsementSha256','reason','sourceReference'])]);
  if(!sha(recording?p.requirementSha256:p.endorsementSha256))return bad('Select the specific payee requirement or endorsement and its checksum.');
  const fields=recording?{requirementSha256:p.requirementSha256,signerName:wording(p.signerName,200,'the actual signer'),signerCapacity:p.signerCapacity===null?null:wording(p.signerCapacity,200,'the signer’s capacity'),
    endorsementDate:sourceDay(p.endorsementDate),evidence:collectionEvidence(p.evidence)}:{endorsementSha256:p.endorsementSha256,reason:wording(p.reason,500,'the reason for retracting the endorsement'),
    sourceReference:wording(p.sourceReference,200,'the correction source reference')};
  return {action:p.action,...headPin(p),payeeId:id(p.payeeId),...fields};
}
export function endorsementFacts(cmd:V,record:V|null,createdAt:string){
  const item=record?.endorsements?.items.find((p:V)=>p.payeeId===cmd.payeeId);if(!item||item.status==='withdrawn')return caseConflict('Select an active payee requirement on this held check.');
  if(cmd.action==='record_endorsement'){
    if(item.status!=='outstanding'||item.requirement.sha256!==cmd.requirementSha256)return caseConflict('The payee requirement changed or already has an endorsement.');
    if(cmd.endorsementDate<record!.heldCheck.checkDate||cmd.endorsementDate>createdAt.slice(0,10))return bad('Use the actual endorsement date from the issue of the check through today.');
    if(payeeKey(cmd.signerName)!==payeeKey(item.payeeName)&&!cmd.signerCapacity)return bad('Record the capacity of the representative who signed for this payee.');
    return {payeeId:cmd.payeeId,requirementSha256:cmd.requirementSha256,signerName:cmd.signerName,signerCapacity:cmd.signerCapacity,
      endorsementDate:cmd.endorsementDate,evidence:cmd.evidence};
  }
  if(item.status!=='endorsed'||item.endorsement?.event.sha256!==cmd.endorsementSha256)return caseConflict('Select this payee’s current endorsement to retract it.');
  return {payeeId:cmd.payeeId,endorsementSha256:cmd.endorsementSha256,reason:cmd.reason,sourceReference:cmd.sourceReference};
}
export function retainedEndorsementCommand(e:V){
  return endorsementInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,...e.data});
}
export function projectEndorsement(record:V,e:V){
  const event={id:e.id,revision:e.revision,sha256:e.sha256},facts={...e.data,event,actor:e.actor,createdAt:e.createdAt};
  const items=(record.endorsements.items as V[]).map(v=>v.payeeId!==e.data.payeeId?v:e.action==='record_endorsement'?{...v,status:'endorsed',endorsement:facts}:
    {...v,status:'outstanding',endorsement:null,lastRetraction:facts});
  return {...record,endorsements:{items,outstandingCount:items.filter(v=>v.status==='outstanding').length}};
}
