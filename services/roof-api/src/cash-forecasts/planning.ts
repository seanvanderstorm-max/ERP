import {documentPin} from './p9a.js';
import {authorizeJob} from '../documents/service.js';
import {verifyPrivateEvidence} from '../claims/amendment-base.js';
import {newLine} from './lines.js';
import {conflict,wording,type Env,type V} from './model.js';
export const docGrants=['jobs:read','documents:read'];
export const ref=(v:unknown)=>wording(v,180,'the identifying reference');
export function uniqueFact(env:Env,key:string){if(env.plan!.lines.some((r:V)=>r.source?.businessKey===key))return conflict('This forecast already includes the same source and installment.');}
export const businessKey=(kind:string,...parts:string[])=>JSON.stringify([kind,...parts.map(x=>x.trim().replace(/\s+/g,' ').toLowerCase())]);
export const cashOut=(kind:string,label:string,date:string,amountCents:string,source:V,extra:V={})=>newLine({direction:'outflow',category:kind,sourceKind:kind,label,date,amountCents,confidence:'committed',source,...extra});
export const privateEvidence=(env:Env,v:V)=>documentPin(env,v);
export const retainedDocument=async(env:Env,e:V)=>{const p=e.data.evidence;await authorizeJob(env.c,env.ctx,p.jobId,'documents:read');await verifyPrivateEvidence(env.c,p.jobId,{...p,kind:'job_document'},false);};

