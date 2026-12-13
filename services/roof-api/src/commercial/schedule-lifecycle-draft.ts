import {checkCommercialScheduleReview,prepareCommercialSchedule} from './schedule-review.js';

/**
 * Unconnected transition model for synthetic design checks. The caller supplies
 * actors and the current source: neither is authenticated here. This model is
 * not persistence, authorization, an approval, release or accounting command.
 * Never expose it as a workflow without transactional live checks and audit.
 */
type Candidate=ReturnType<typeof prepareCommercialSchedule>['candidate'];
export type ScheduleDraft={state:'draft'|'in_review'|'reviewed';revision:number;candidate:Candidate;candidateSha256:string;preparedBy:string;reviewedBy:string|null;reviewNote:string;authority:'caller_declared_unverified';financialEffect:'none';postingAuthorized:false;reviewPersisted:false};
const fail=():never=>{throw Error('Commercial schedule transition could not be verified');};
const uuid=(v:unknown):string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)?v.toLowerCase():fail();
const exact=(v:unknown,keys:readonly string[]):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const canonical=(value:unknown):string=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a<b?-1:a>b?1:0)):v);
const snapshotKeys=['state','revision','candidate','candidateSha256','preparedBy','reviewedBy','reviewNote','authority','financialEffect','postingAuthorized','reviewPersisted'];

/** Only returns an in-memory, explicitly unauthenticated model. */
export function draftCommercialSchedule(schedule:unknown,actor:unknown):ScheduleDraft{
 const prepared=prepareCommercialSchedule(schedule),preparedBy=uuid(actor);
 return {state:'draft',revision:1,candidate:prepared.candidate,candidateSha256:prepared.sha256,preparedBy,reviewedBy:null,reviewNote:'',authority:'caller_declared_unverified',financialEffect:'none',postingAuthorized:false,reviewPersisted:false};
}

/** A future service must revalidate current membership/source and persist atomically. */
export function transitionCommercialSchedule(snapshot:unknown,command:unknown):ScheduleDraft{
 snapshot=structuredClone(snapshot);command=structuredClone(command);
 if(!exact(snapshot,snapshotKeys)||!exact(command,['action','actor','expectedRevision','currentSource','acknowledgedSha256','reviewNote']))return fail();
 const state=snapshot.state,revision=snapshot.revision;
 if(!['draft','in_review','reviewed'].includes(String(state))||!Number.isSafeInteger(revision)||Number(revision)<1||Number(revision)>=1000000||command.expectedRevision!==revision||snapshot.authority!=='caller_declared_unverified'||snapshot.financialEffect!=='none'||snapshot.postingAuthorized!==false||snapshot.reviewPersisted!==false||!snapshot.candidate||typeof snapshot.candidate!=='object')return fail();
 const candidate=snapshot.candidate as Candidate,recomputed=prepareCommercialSchedule(candidate.schedule),preparedBy=uuid(snapshot.preparedBy),actor=uuid(command.actor);
 if(canonical(candidate)!==canonical(recomputed.candidate)||snapshot.candidateSha256!==recomputed.sha256||typeof snapshot.reviewNote!=='string')return fail();
 if(state==='reviewed'?snapshot.reviewedBy===null||uuid(snapshot.reviewedBy)===preparedBy||!snapshot.reviewNote.trim():snapshot.reviewedBy!==null||snapshot.reviewNote!=='')return fail();
 const supplied=command.currentSource;
 if(!exact(supplied,['jobId','branchId','contractId','contractVersionId','contractSnapshotSha256'])||typeof supplied.contractSnapshotSha256!=='string'||!/^[a-f0-9]{64}$/.test(supplied.contractSnapshotSha256))return fail();
 const source={jobId:uuid(supplied.jobId),branchId:uuid(supplied.branchId),contractId:uuid(supplied.contractId),contractVersionId:uuid(supplied.contractVersionId),contractSnapshotSha256:supplied.contractSnapshotSha256};
 if(canonical(source)!==canonical(candidate.schedule.source))return fail();
 if(command.action==='submit'){
  if(state!=='draft'||command.acknowledgedSha256!==snapshot.candidateSha256||command.reviewNote!=='')return fail();
  return {...snapshot as ScheduleDraft,state:'in_review',revision:Number(revision)+1};
 }
 if(command.action==='review'){
  if(state!=='in_review'||typeof command.reviewNote!=='string'||!command.reviewNote.trim()||command.reviewNote.length>2000||/[\x00-\x1f\x7f]/.test(command.reviewNote))return fail();
  checkCommercialScheduleReview({schedule:candidate.schedule,submittedSha256:snapshot.candidateSha256,expectedSha256:command.acknowledgedSha256,preparedBy,reviewer:actor,currentSource:source});
  return {...snapshot as ScheduleDraft,state:'reviewed',revision:Number(revision)+1,reviewedBy:actor,reviewNote:command.reviewNote.trim()};
 }
 return fail();
}
