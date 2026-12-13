import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {bad,conflict,headPin,wording,type V} from './amendment-base.js';

export function reviewInput(p:V){
  exact(p,['action','expectedRevision','expectedSha256','note']);
  if(p.action!=='approve'&&p.action!=='return')return bad('Choose whether to approve or return the amendment.');
  return {...headPin(p),action:p.action,note:wording(p.note,500,'the independent review note')};
}
export function reviewedAmendment(prior:V,cmd:ReturnType<typeof reviewInput>,actor:string,createdAt:string){
  if(prior.revision!==cmd.expectedRevision||prior.sha256!==cmd.expectedSha256)return conflict('The amendment changed. Review the current price revision.');
  if(prior.status!=='draft'||!prior.pricing||prior.action!=='price')return conflict('Choose a priced amendment draft awaiting independent review.');
  if(prior.preparedBy===actor)throw new ApiError('SEPARATION_OF_DUTIES',403,'Another staff member must review this price revision.');
  return {action:'review',status:cmd.action==='approve'?'approved_for_presentation':'returned',review:{decision:cmd.action,note:cmd.note,
    reviewedRevision:prior.revision,reviewedSha256:prior.sha256,reviewedBy:actor,reviewedAt:createdAt}};
}
