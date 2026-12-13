import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt} from './contract-facts.js';
import {positionHistory,positionPin,positionVisible} from './contract-positions.js';
import {treatmentHistory,treatmentPin,treatmentVisible,type TreatmentReceipt} from './customer-retainage-treatment.js';
import {controlHistory,controlPin,controlVisible,type ControlReceipt} from './external-controls.js';
import {currentRollforward,rollforwardHistory,rollforwardPin,rollforwardVisible,type RollforwardReceipt} from './period-rollforwards.js';
import {currentPositionCandidate} from './position-evidence.js';
import {itemHistory,itemPin,itemsAt,itemVisible,type ItemReceipt} from './reconciling-items.js';

export type CloseProof={rollforward:RollforwardReceipt;control:ControlReceipt|null;retainage:TreatmentReceipt|null;items:ItemReceipt[]};
export const closeProofVisible=(now:RequestContext,r:CloseProof)=>rollforwardVisible(now,r.rollforward)&&(!r.control||controlVisible(now,r.control))&&
  (!r.retainage||treatmentVisible(now,r.retainage))&&r.items.every(i=>itemVisible(now,i));
export function closeCandidate(r:CloseProof){
  const pos=r.rollforward.closing,e=pos.event,c=e.candidate,amounts=c.amounts,control=r.control?.event;
  const openItems=r.items.map(i=>({...itemPin(i.event),itemId:i.event.itemId,originCutoff:i.event.originCutoff,differenceCents:i.event.differenceCents}));
  const raw={jobId:e.jobId,cutoff:e.cutoff,currency:'USD',position:positionPin(e),billing:c.billing,price:c.earned.price,forecast:c.earned.forecast,measurement:c.earned.measurement,
    acceptances:c.earned.acceptances,control:control?controlPin(control):null,controlStatus:control?'accepted':'missing',rollforward:rollforwardPin(r.rollforward.event),
    retainage:r.retainage?treatmentPin(r.retainage.event):null,openItems,figures:{...amounts,billedExcludingRetainageCents:String(BigInt(amounts.grossBilledCents)-BigInt(amounts.retainedIncludedCents)),
      externalControlCents:control?.amounts.normalizedExternalCents??null,differenceCents:control?.amounts.differenceCents??null,
      openDifferenceCents:String(openItems.reduce((n,i)=>n+BigInt(i.differenceCents),0n))}};
  return {...raw,sha256:proposalHash(raw)};
}
export async function currentCloseProof(c:PoolClient,now:RequestContext,job:V,cutoff:string):Promise<{state:string;proof:CloseProof|null}>{
  const blocked=(state:string)=>({state,proof:null});
  const pos=(await positionHistory(c,job,cutoff)).filter(r=>r.event.decision==='accept').at(-1);if(!pos)return blocked('missing_position');
  if(!positionVisible(now,pos))return blocked('restricted');
  const live=await currentPositionCandidate(c,now,job,cutoff);if(live.proof?.candidate.sha256!==pos.event.candidate.sha256)return blocked(live.state==='restricted'?'restricted':'stale_position');
  const rollforward=(await rollforwardHistory(c,job,cutoff)).at(-1);if(!rollforward)return blocked('missing_rollforward');
  if(!rollforwardVisible(now,rollforward))return blocked('restricted');
  if(rollforward.closing.event.sha256!==pos.event.sha256||(await currentRollforward(c,now,job,cutoff))?.sha256!==rollforward.event.candidate.sha256)return blocked('stale_rollforward');
  const controls=await controlHistory(c,job,cutoff),control=controls.filter(r=>r.event.decision==='accept').at(-1)??null,head=controls.at(-1);
  if(head&&!controlVisible(now,head)||control&&!controlVisible(now,control))return blocked('restricted');
  if(head?.event.action==='record_external_control')return blocked('pending_control');if(control&&control.event.position.sha256!==pos.event.sha256)return blocked('stale_control');
  const retainage=(await treatmentHistory(c,job,cutoff)).at(-1)??null;
  if(retainage&&!treatmentVisible(now,retainage))return blocked('restricted');
  if(retainage&&(retainage.event.billing.sha256!==pos.proof.billing.event.sha256||retainage.event.base.sha256!==pos.proof.assignment.event.base.sha256))return blocked('stale_retainage');
  const items=await itemsAt(c,job,cutoff,'open'),proof={rollforward,control,retainage,items};return closeProofVisible(now,proof)?{state:'available',proof}:blocked('restricted');
}
export async function historicalCloseProof(c:PoolClient,job:V,cutoff:string,v:V):Promise<CloseProof>{
  const rollforward=(await rollforwardHistory(c,job,cutoff,v.rollforward.revision)).at(-1);
  if(!rollforward||rollforward.event.sha256!==v.rollforward.sha256)return workpaperCorrupt();
  const pos=rollforward.closing.event;
  const control=v.control?(await controlHistory(c,job,cutoff,v.control.revision)).at(-1)??null:null;
  if(v.control&&(!control||control.event.sha256!==v.control.sha256||control.event.decision!=='accept'||control.event.position.sha256!==pos.sha256))return workpaperCorrupt();
  const retainage=v.retainage?(await treatmentHistory(c,job,cutoff,v.retainage.revision)).at(-1)??null:null;
  if(v.retainage&&(!retainage||retainage.event.sha256!==v.retainage.sha256||retainage.event.billing.sha256!==pos.candidate.billing.sha256||retainage.event.base.sha256!==rollforward.closing.proof.assignment.event.base.sha256))return workpaperCorrupt();
  const items:ItemReceipt[]=[];let prev='';
  for(const pin of v.openItems){
    const r=(await itemHistory(c,job,pin.itemId,pin.revision)).at(-1);
    if(!r||r.event.sha256!==pin.sha256||r.event.status!=='open'||r.event.date>cutoff||r.event.itemId<=prev)return workpaperCorrupt();items.push(r);prev=r.event.itemId;
  }
  const proof={rollforward,control,retainage,items};
  if(proposalHash(closeCandidate(proof))!==proposalHash(v))return workpaperCorrupt();return proof;
}
