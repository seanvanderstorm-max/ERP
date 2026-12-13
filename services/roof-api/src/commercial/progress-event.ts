import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {validateRetainage} from './progress-retainage.js';
type V=Record<string,any>;
const states={prepare:'draft',submit:'in_review',accept:'accepted',return:'returned'} as const;
type Action=keyof typeof states;
const corrupt=():never=>{throw new ApiError('PROGRESS_INTEGRITY',503,'Retained commercial application evidence could not be verified');};
export function eventFrom(row:V,contractId:string){
  const e=row.event;
  if(!e||e.contractId!==contractId||e.revision!==row.revision||e.id!==row.id||e.actor!==row.actor||e.action!==row.action||
    !Object.hasOwn(states,e.action)||states[e.action as Action]!==e.state||e.scheduleSha256!==row.schedule_sha256||e.scheduleRevision!==row.schedule_revision||
    proposalHash({previousSha256:row.previous_sha256,event:e})!==row.event_sha256)return corrupt();
  if(Object.hasOwn(e,'retainage')||Object.hasOwn(e,'retainageRelease'))validateRetainage(e.totals,e.retainage,e.retainageRelease);
  return {...e,sha256:row.event_sha256} as V;
}

