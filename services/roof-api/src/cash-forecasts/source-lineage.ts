import {requireGrant} from '../auth/context.js';
import {acceptedVersion} from '../cash/payer-split.js';
import {collectionJobAccess,journalRows,promiseTable} from '../claim-collections/collection-job-journal.js';
import {verifyPrivateEvidence} from '../claims/amendment-base.js';
import {authorizeJob} from '../documents/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {linePin} from './lines.js';
import {corrupt,edition,id,type Env,type V} from './model.js';
import {history} from './service.js';
import {actualEvidence,approvedActual,bankEvidence} from './weekly-actual.js';

const tables:Record<string,string>={bill:'payable_version',milestone:'billing_version',customer_application:'cash_version',supplier_application:'disbursement_version',retainage_release:'disbursement_version'};
const required:Record<string,string[]>={invoice:['billing:read','cash:read'],bill:['payables:read','disbursements:read'],purchase:['purchasing:read','payables:read'],milestone:['billing:read','contracts:read'],promise:['claim-collections:read','billing:read']};
async function frozenNative(env:Env,kind:string,p:V,jobId:string):Promise<V>{
  if(kind==='invoice')return acceptedVersion(env.c,env.ctx,'invoice',p);
  if(kind==='promise'){
    const {job}=await collectionJobAccess(env.c,env.ctx,jobId),rows=await journalRows(env.c,promiseTable,job,id(p.id)),r=rows.find(r=>r.id===p.versionId);
    if(!r||r.event_sha256!==p.sha256)return corrupt();return r.event;
  }
  if(kind==='purchase'){
    const r=(await env.c.query('SELECT * FROM roof_ops.purchase_issue_event WHERE issue_id=$1 AND id=$2',[p.id,p.versionId])).rows[0];
    if(!r||r.snapshot_sha256!==p.sha256||proposalHash(r.snapshot)!==p.sha256||r.snapshot?.purchaseSnapshot?.jobId!==jobId||proposalHash(r.snapshot.payload)!==r.snapshot.payloadSha256)return corrupt();
    return r.snapshot;
  }
  const table=tables[kind];if(!table)return corrupt();
  const r=(await env.c.query('SELECT * FROM roof_ops.'+table+' WHERE record_id=$1 AND id=$2',[p.id,p.versionId])).rows[0],s=r?.snapshot;
  const expected=({bill:'bill',milestone:'authority',customer_application:'application',supplier_application:'application',retainage_release:'retainage_release'} as Record<string,string>)[kind];
  if(!s||r.action!=='accept'||r.snapshot_sha256!==p.sha256||proposalHash(s)!==p.sha256||s.state!=='accepted'||s.kind!==expected||s.id!==p.id||s.tenantId!==env.ctx.tenantId||s.entityId!==env.ctx.entityId)return corrupt();
  if((kind==='bill'&&s.packet.source.effective.snapshot.jobId!==jobId)||(kind==='milestone'&&s.packet.job.id!==jobId))return corrupt();
  return s;
}
export async function verifiedForecastSources(env:Env,facts:V,basis:V):Promise<V[]>{
  const all:V[]=[],visited=new Set<string>();let through:V|null=basis;
  while(through){if(visited.has(through.id))return corrupt();visited.add(through.id);
    const parent:Env=await history({...env,history:[],plan:null},through.id,through.revision);
    if(parent.history.at(-1)?.sha256!==through.sha256)return corrupt();
    all.unshift(...parent.history);through=parent.history[0]?.result.parent??null;}
  const supports=new Map<string,V>(),origins=new Map<string,V[]>();
  for(const e of all){if(e.result.sourceEvidence?.pin)supports.set(e.result.sourceEvidence.pin.basisSha256,e.result.sourceEvidence);
    for(const line of e.result.changes??[]){let editions=origins.get(line.id);if(!editions)origins.set(line.id,editions=[]);editions.push(edition(e));}}
  const resources=new Map<string,V>(),lines:V[]=[];
  async function doc(p:V,defaultJob?:string){
    const jobId=p.jobId??defaultJob;if(!jobId||!p.documentId||!p.versionId||!p.sha256)return corrupt();
    const source={jobId,documentId:p.documentId,versionId:p.versionId,sha256:p.sha256},key='document:'+proposalHash(source);
    if(!resources.has(key)){await authorizeJob(env.c,env.ctx,jobId,'documents:read');await verifyPrivateEvidence(env.c,jobId,{...source,kind:'job_document'},false);
      resources.set(key,{kind:'forecast_document',key,source});}return key;
  }
  async function native(kind:string,p:V):Promise<string>{
    for(const g of required[kind]??[])requireGrant(env.ctx,g);const original=supports.get(p.basisSha256);if(!original)return corrupt();
    const {pin,...v}=original;if(proposalHash({kind,...v})!==pin.basisSha256||p.id!==pin.id||p.sha256!==pin.sha256||p.versionId!==pin.versionId||p.jobId!==pin.jobId)return corrupt();
    const key=kind+':'+pin.jobId+':'+pin.versionId+':'+pin.sha256,stored=resources.get(key);if(stored?.assessments?.includes(pin.basisSha256))return key;
    await authorizeJob(env.c,env.ctx,p.jobId,'jobs:read');const s=await frozenNative(env,kind,p,p.jobId),subKeys:string[]=[];
    if(kind==='invoice'&&s.packet.job.id!==p.jobId)return corrupt();
    for(const proof of [...(s.packet?.documents??[]),...(s.packet?.sourceProofs??[])])if(proof.versionId&&proof.sha256)subKeys.push(await doc(proof,p.jobId));
    const claims:[string,V][]=[];
    if(kind==='invoice')for(const a of v.applications??[])claims.push(['customer_application',a]);
    if(kind==='bill'){for(const a of v.applications??[])claims.push(['supplier_application',a]);for(const a of v.claims??[])claims.push(['retainage_release',a]);}
    if(kind==='purchase')for(const a of v.claims??[])claims.push(['bill',a]);
    if(kind==='milestone')for(const a of v.claims??[])claims.push(['invoice',a]);
    for(const [k,a] of claims){const ck=k+':'+p.jobId+':'+a.versionId+':'+a.sha256;if(!resources.has(ck)){const child=await frozenNative(env,k,a,p.jobId);
      if(k==='invoice'&&child.packet.job.id!==p.jobId)return corrupt();
      resources.set(ck,{kind:'native_forecast_source',key:ck,sourceKind:k,source:{id:a.id,jobId:p.jobId,versionId:a.versionId,sha256:a.sha256}});}subKeys.push(ck);}
    resources.set(key,{kind:'native_forecast_source',key,sourceKind:kind,source:{id:pin.id,jobId:pin.jobId,versionId:pin.versionId,sha256:pin.sha256},label:v.label,assessments:[...new Set<string>([...(stored?.assessments??[]),pin.basisSha256])].sort(),refKeys:[...new Set<string>([...(stored?.refKeys??[]),...subKeys])].sort()});return key;
  }
  const byEdition=(p:V)=>{const e=all.find(e=>e.planId===p.id&&e.revision===p.revision&&e.sha256===p.sha256);return e??corrupt();};
  const proof=facts.openingEvidence,refKeys:string[]=[];let opened:V;
  if(proof?.kind==='weekly_actual'){
    const approved=byEdition(proof.observation);
    const chain=await history({...env,history:[],plan:null},approved.planId,approved.revision);
    const previous=approvedActual(chain,proof.observation);await actualEvidence(chain,previous.observed,false);
    if(proposalHash(previous.source)!==proposalHash(proof.source)||previous.amounts.closingCents!==facts.openingCents)return corrupt();
    if(previous.observed.data.sourceKind==='private_statement')refKeys.push(await doc(previous.source));
    else{const checked=await bankEvidence(chain,previous.source,false),bank=previous.source,key='bank_review:'+bank.versionId+':'+bank.sha256;
      resources.set(key,{kind:'native_forecast_source',key,sourceKind:'bank_review',source:bank});refKeys.push(key);}
    opened={observation:edition(previous.observed),review:edition(previous.approval),sourceKind:previous.observed.data.sourceKind};
  }else{
    const original=all.find(e=>e.action==='propose_opening'),review=all.find(e=>e.action==='approve_opening'&&e.planId===original?.planId);
    if(!original||!review||original.actor===review.actor||review.result.openingCents!==facts.openingCents)return corrupt();
    if(proof?.documentId){if(proposalHash(proof)!==proposalHash(original.data.evidence))return corrupt();refKeys.push(await doc(proof));}
    else if(proof?.kind!=='new_company_zero'||proof.observation.sha256!==original.sha256||original.data.openingCents!=='0')return corrupt();
    opened={observation:edition(original),review:edition(review),sourceKind:proof?.documentId?'private_document':'new_company_zero'};
  }
  const openingKey='opening:'+opened.review.sha256;resources.set(openingKey,{kind:'forecast_opening',key:openingKey,openingCents:facts.openingCents,...opened,refKeys});
  const offsets=new Map<string,V[]>();for(const e of all){for(const r of e.result.outstandingCarried??[]){
    const declaration=byEdition(r.declaration),initial=e.result.initialLines?.find((l:V)=>l.id===r.id);
    if(declaration.action!=='declare_roll_outstanding'||declaration.data.line.sha256!==r.sha256||declaration.data.remainingCents!==r.remainingCents||
       !initial||initial.amountCents!==r.remainingCents||initial.date!==declaration.data.followUpOn)return corrupt();
    let changes=offsets.get(r.id);if(!changes)offsets.set(r.id,changes=[]);
    changes.push({declaration:edition(declaration),successor:edition(e),before:{id:r.id,revision:r.revision,sha256:r.sha256},after:linePin(initial),statement:declaration.data.statement});}}
  for(const row of facts.lines){const {sha256,...contents}=row;if(proposalHash(contents)!==sha256)return corrupt();const refs:string[]=[];
    if(required[row.sourceKind])refs.push(await native(row.sourceKind,row.source));
    if(row.promise)refs.push(await native('promise',row.promise));
    for(const proof of [row.source?.evidence,row.hold?.evidence])if(proof)refs.push(await doc(proof));
    const carried=[];for(const r of offsets.get(row.id)??[]){const statementKey=await doc(r.statement);refs.push(statementKey);carried.push({...r,statementKey});}
    lines.push({kind:'forecast_line',...(carried.length?{carried}:{}),line:linePin(row),label:row.label,date:row.date,amountCents:row.amountCents,direction:row.direction,
      sourceKind:row.sourceKind,...(row.source?.basisSha256?{basisSha256:row.source.basisSha256}:{}),...(row.promise?{promiseBasisSha256:row.promise.basisSha256}:{}),forecastEditions:origins.get(row.id)??[],refKeys:[...new Set(refs)].sort()});}
  return [...lines,...[...resources.values()].sort((a,b)=>a.key.localeCompare(b.key))];
}

