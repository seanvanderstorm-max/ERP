import {bad,headPin,id,sha,verifyPrivateEvidence,wording,type V} from '../claims/amendment-base.js';
import {requireGrant,type RequestContext} from '../auth/context.js';
import type {PoolClient} from 'pg';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {fileConflict} from './depreciation-errors.js';
import {sourceParagraph} from './mortgage-draws.js';

export const emptyRequestPackets=()=>({count:0,latest:null});
function distinct(values:string[],label:string){
  if(new Set(values).size!==values.length)return bad('Use each '+label+' only once.');
}
export function packetInput(p:V):V{
  exact(p,['action','expectedRevision','expectedSha256','priorPacketSha256','title','note','reason','evidence','requests']);
  if(p.priorPacketSha256!==null&&!sha(p.priorPacketSha256))return bad('Select the preceding packet edition.');
  if(!Array.isArray(p.evidence)||!p.evidence.length||p.evidence.length>200||!Array.isArray(p.requests)||!p.requests.length||p.requests.length>200)
    return bad('Choose 1 to 200 completed evidence items and 1 to 200 requested amount lines for this packet.');
  const evidence=p.evidence.map((d:V)=>{exact(d,['itemId','completionSha256']);if(!sha(d.completionSha256))return bad('Select the exact completed evidence.');
    return {itemId:id(d.itemId),completionSha256:d.completionSha256};});
  distinct(evidence.map(v=>v.itemId),'selected evidence item');const selected=new Set(evidence.map(v=>v.itemId));
  const requests=p.requests.map((r:V)=>{
    exact(r,['code','description','amountCents','evidenceItemIds']);
    if(typeof r.code!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$/.test(r.code.trim()))return bad('Use a unique request code of up to 40 letters, numbers, underscores, dots or hyphens.');
    if(typeof r.amountCents!=='string'||!/^[1-9]\d{0,14}$/.test(r.amountCents))return bad('Enter the requested amount in positive whole cents.');
    if(!Array.isArray(r.evidenceItemIds)||!r.evidenceItemIds.length||r.evidenceItemIds.length>evidence.length)return bad('Choose supporting packet evidence for every requested amount.');
    const evidenceItemIds=r.evidenceItemIds.map(id).sort();distinct(evidenceItemIds,'supporting item per amount line');
    if(evidenceItemIds.some(v=>!selected.has(v)))return bad('Amount lines can cite only evidence selected in this packet.');
    return {code:r.code.trim().toUpperCase(),description:wording(r.description,300,'the requested work or amount description'),amountCents:r.amountCents,evidenceItemIds};
  });
  distinct(requests.map(r=>r.code),'request code');const note=p.note===null?null:sourceParagraph(p.note,1000,'the packet note');
  return {action:p.action,...headPin(p),priorPacketSha256:p.priorPacketSha256,title:wording(p.title,200,'the packet title'),note,
    reason:p.reason===null?null:wording(p.reason,500,'the reason for correcting the packet'),evidence,requests};
}
function packetContent(d:V){return {title:d.title,note:d.note,statement:d.statement,maximumCents:d.maximumCents,totalRequestedCents:d.totalRequestedCents,
  evidence:d.evidence,requests:d.requests,pendingRequirements:d.pendingRequirements};}
export function packetFacts(cmd:V,file:V|null):V{
  if(!file)return fileConflict('Open the depreciation file before preparing a request packet.');
  const previous=file.requestPackets?.latest??null;
  if((previous?.event.sha256??null)!==cmd.priorPacketSha256)return fileConflict('The current packet has changed. Review its latest edition.');
  if((previous===null)!==(cmd.reason===null))return bad('Enter a correction reason for each new edition of an existing packet.');
  const items:V[]=file.completionChecklist?.items??[],byId=new Map(items.map(v=>[v.itemId,v]));
  const evidence=(cmd.evidence as V[]).map(p=>{
    const row=byId.get(p.itemId),c=row?.completion;
    if(!row||row.status!=='completed'||!c||c.event.sha256!==p.completionSha256)return fileConflict('Choose active, completed evidence from this file at its current receipt.');
    return {itemId:row.itemId,itemName:row.itemName,requirementReference:row.requirementReference,requirement:row.requirement,
      completion:c.event,completedDate:c.completedDate,note:c.note,evidence:c.evidence};
  });
  const total=(cmd.requests as V[]).reduce((sum,v)=>sum+BigInt(v.amountCents),0n);
  if(total>BigInt(file.recoverableMaximumCents))return fileConflict('The requested total exceeds the recoverable maximum on this file’s pinned carrier statement.');
  const selected=new Set(evidence.map(v=>v.itemId)),pendingRequirements=items.filter(i=>i.status!=='withdrawn'&&!selected.has(i.itemId))
    .map(i=>({itemId:i.itemId,itemName:i.itemName,requirement:i.requirement}));
  const content={title:cmd.title,note:cmd.note,statement:file.statement,maximumCents:file.recoverableMaximumCents,totalRequestedCents:String(total),evidence,requests:cmd.requests,pendingRequirements};
  if(previous&&proposalHash(packetContent(previous))===proposalHash(content))return fileConflict('Change the packet contents before saving a corrected edition.');
  return {version:(previous?.version??0)+1,previous:previous?.event??null,reason:cmd.reason,...content};
}
export function retainedPacketInput(e:V){
  const d=e.data;return packetInput({action:e.action,expectedRevision:e.revision-1,expectedSha256:e.previousSha256,priorPacketSha256:d.previous?.sha256??null,
    title:d.title,note:d.note,reason:d.reason,requests:d.requests,evidence:d.evidence.map((v:V)=>({itemId:v.itemId,completionSha256:v.completion.sha256}))});
}
export const packetEntry=(e:V):V=>({...e.data,event:{id:e.id,revision:e.revision,sha256:e.sha256},actor:e.actor,createdAt:e.createdAt});
export function projectPacket(file:V,e:V){return {...file,requestPackets:{count:e.data.version,latest:packetEntry(e)}};}
export async function verifyPacketDocuments(c:PoolClient,now:RequestContext,job:V,attachments:V[]){
  const seen=new Set<string>();
  for(const {evidence} of attachments){
    if(evidence.kind==='job_document'&&!seen.has(evidence.versionId)){
      requireGrant(now,'documents:read',job.branchId);await verifyPrivateEvidence(c,job.id,evidence,true);seen.add(evidence.versionId);
    }
  }
}
function differences(before:V[],after:V[],key:string){
  const old=new Map(before.map(v=>[v[key],v])),current=new Map(after.map(v=>[v[key],v])),rows:V[]=[];
  for(const value of new Set([...old.keys(),...current.keys()])){
    const a=old.get(value)??null,b=current.get(value)??null;
    if(proposalHash(a)!==proposalHash(b))rows.push({[key]:value,status:!a?'added':!b?'removed':'changed',before:a,after:b});
  }return rows;
}
export function comparePackets(from:V,to:V){
  return {from,to,requestedDifferenceCents:String(BigInt(to.totalRequestedCents)-BigInt(from.totalRequestedCents)),
    changedRequests:differences(from.requests,to.requests,'code'),changedEvidence:differences(from.evidence,to.evidence,'itemId'),financialEffect:'none'};
}
