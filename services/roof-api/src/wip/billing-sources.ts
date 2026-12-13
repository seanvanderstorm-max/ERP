import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,id,positive,sha,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt} from './contract-facts.js';
import {workpaperToday} from './policy-reviews.js';
import {reviewedJobSources} from './reviewed-job-sources.js';

export const billingSourceTable='roof_ops.wip_billing_source_event';
const fields=['sourceSystem','accountReference','documentKey','reference','lineReference','kind','billingDate','description','grossCents','retainedCents','taxCents','reverses','evidence','reason'];
const pick=(cmd:V)=>Object.fromEntries(fields.map(k=>[k,cmd[k]]));
const economic=(v:V)=>proposalHash([payeeKey(v.documentKey),payeeKey(v.lineReference)]);
const identity=(v:V)=>proposalHash([payeeKey(v.sourceSystem),payeeKey(v.accountReference),economic(v)]);
const abs=(a:bigint)=>a<0n?-a:a;
const signed=(v:unknown)=>typeof v==='string'&&/^(0|-?[1-9]\d{0,14})$/.test(v);
const direction=(d:V)=>BigInt(d.grossCents)!==0n?BigInt(d.grossCents):BigInt(d.taxCents);
function input(p:V):V{
  const head=headPin(p),shared=['action','expectedRevision','expectedSha256'];
  if(p.action==='review_billing_line'){exact(p,[...shared,'decision','reason']);if(!['verify','return'].includes(p.decision))return bad('Choose an independent billing review.');
    return {action:p.action,...head,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the review evidence')};}
  exact(p,[...shared,...fields]);if(p.action!=='record_billing_line'||!['invoice','credit','reversal'].includes(p.kind)||![p.grossCents,p.retainedCents,p.taxCents].every(signed)||
    !head.expectedRevision&&p.reason!==null)return bad('Identify a posted invoice line, credit or sourced reversal and report signed whole cents.');
  const gross=BigInt(p.grossCents),held=BigInt(p.retainedCents),tax=BigInt(p.taxCents),dir=direction(p);
  if(!dir||p.kind==='invoice'&&dir<0n||p.kind==='credit'&&dir>0n||abs(held)>abs(gross)||held*dir<0n||tax*dir<0n)return bad('Use consistent signed gross, included retainage and tax; tax-only lines may have zero gross.');
  let reverses=null;if(p.kind==='reversal'){
    exact(p.reverses,['sourceId','revision','sha256']);if(!positive(p.reverses.revision)||!sha(p.reverses.sha256))return bad('Identify the exact original verified billing source being reversed.');
    reverses={sourceId:id(p.reverses.sourceId),revision:p.reverses.revision,sha256:p.reverses.sha256};
  }else if(p.reverses!==null)return bad('An original invoice or credit cannot reference a reversal target.');
  return {action:p.action,...head,sourceSystem:wording(p.sourceSystem,100,'the posting system'),accountReference:wording(p.accountReference,160,'the company or ledger file'),
    documentKey:wording(p.documentKey,160,'the stable original document identity'),reference:wording(p.reference,160,'the printed invoice or credit reference'),lineReference:wording(p.lineReference,100,'the source line'),
    kind:p.kind,billingDate:sourceDay(p.billingDate),description:sourceParagraph(p.description,1000,'the billed work or credit'),grossCents:p.grossCents,retainedCents:p.retainedCents,taxCents:p.taxCents,
    reverses,evidence:evidence(p.evidence),reason:head.expectedRevision?wording(p.reason,500,'the correction basis'):null};
}
export function billingSource(e:V):V{
  const d=e.data;return {sourceKind:'external_billing',id:e.id,sourceId:e.sourceId,revision:e.revision,sha256:e.sha256,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,
    ...Object.fromEntries(fields.filter(k=>!['evidence','reason'].includes(k)).map(k=>[k,d[k]])),economicKey:economic(d),verifiedAt:e.createdAt,bookStatus:'externally_recorded',
    apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/billing-sources/'+e.sourceId+'/revisions/'+e.revision};
}
async function target(c:PoolClient,job:V,d:V,fresh=false):Promise<V|null>{
  if(!d.reverses)return null;const pin=d.reverses,h=await billingSourceHistory(c,job,pin.sourceId,fresh?undefined:pin.revision);
  const r=fresh?h.filter(v=>v.event.status==='verified').at(-1):h.at(-1),e=r?.event;
  if(!e||e.status!=='verified'||e.revision!==pin.revision||e.sha256!==pin.sha256||e.data.kind==='reversal'||economic(e.data)===economic(d)||
    d.billingDate<e.data.billingDate||direction(d)*direction(e.data)>=0n){if(fresh)return workpaperConflict('Select the original same-job verified invoice or credit and dated opposing reversal.');return workpaperCorrupt();}
  return e;
}
type Checked={source:V;targetKey:string|null;privateProof:boolean};
export async function billingProof(c:PoolClient,job:V,e:V):Promise<Checked>{
  const t=await target(c,job,e.data);return {source:billingSource(e),targetKey:t?economic(t.data):null,privateProof:e.data.evidence.kind==='job_document'||t?.data.evidence.kind==='job_document'};
}
export function billingGroups(lines:Checked[]){
  const by=new Map<string,Checked[]>();for(const row of lines){const group=by.get(row.source.economicKey)??[];group.push(row);by.set(row.source.economicKey,group);}
  const groups:V[]=[...by].sort(([a],[b])=>a.localeCompare(b)).map(([key,members])=>{
    members.sort((a,b)=>a.source.sourceId.localeCompare(b.source.sourceId));const first=members[0]!;
    const terms=new Set(members.map(({source:s,targetKey})=>JSON.stringify([s.kind,s.billingDate,s.grossCents,s.retainedCents,s.taxCents,targetKey])));
    const good=terms.size===1;
    return {key,status:good?'available':'conflict',source:good?first.source:null,reports:members.map(m=>m.source),reversesKey:good?first.targetKey:null,
      reason:good?null:'The original line has conflicting dated billing amounts or reversal targets.'};});
  const lookup=new Map(groups.map(g=>[g.key,g])),reversals=new Map<string,V[]>();
  for(const g of groups)if(g.reversesKey){const group=reversals.get(g.reversesKey)??[];group.push(g);reversals.set(g.reversesKey,group);}
  const invalid=new Set<string>();
  for(const [key,children] of reversals){
    const original=lookup.get(key),o=original?.source,sums=[0n,0n,0n,0n];let badState=!o||o.kind==='reversal';
    for(const child of children){const s=child.source;if(o&&(s.billingDate<o.billingDate||direction(o)*direction(s)>=0n))badState=true;
      const amounts=[BigInt(s.grossCents),BigInt(s.retainedCents),BigInt(s.taxCents),BigInt(s.grossCents)-BigInt(s.retainedCents)];amounts.forEach((v,i)=>sums[i]=sums[i]!+abs(v));}
    if(o){const capacities=[BigInt(o.grossCents),BigInt(o.retainedCents),BigInt(o.taxCents),BigInt(o.grossCents)-BigInt(o.retainedCents)];if(capacities.some((v,i)=>sums[i]!>abs(v)))badState=true;}
    if(badState)for(const g of [...(original?[original]:[]),...children]){g.status='conflict';g.source=null;g.reason='The source reversals conflict with the remaining gross, retainage, tax or unretained portion of the original.';invalid.add(g.key);}
  }
  return {groups,invalid};
}
async function activeLines(c:PoolClient,job:V,cutoff?:string,skipId?:string|null){
  const rows=(await c.query('SELECT * FROM (SELECT DISTINCT ON(source_id) source_id,revision,event FROM '+billingSourceTable+
    " WHERE job_id=$1 AND event->>'status'='verified' AND ($3::uuid IS NULL OR source_id<>$3) ORDER BY source_id,revision DESC) latest WHERE ($2::text IS NULL OR event#>>'{data,billingDate}'<=$2) ORDER BY source_id",[job.id,cutoff??null,skipId??null])).rows;
  const checked:Checked[]=[];for(const r of rows){const e=(await billingSourceHistory(c,job,r.source_id,r.revision)).at(-1)?.event;if(!e||e.status!=='verified')return workpaperCorrupt();checked.push(await billingProof(c,job,e));}return checked;
}
export async function actualBilling(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const all=await activeLines(c,job,cutoff),visible=all.filter(s=>!s.privateProof||now.grants.includes('documents:read'));
  return {groups:billingGroups(visible).groups,restricted:visible.length!==all.length,scope:{external:now.grants.includes('documents:read')?'available':'restricted'}};
}
const journal=reviewedJobSources({table:billingSourceTable,path:'billing-sources',recordAction:'record_billing_line',input,pick,sourceKey:identity,project:billingSource,
  validateObservation(cmd,active){if(cmd.billingDate>workpaperToday())return bad('Use the actual billing date through today.');
    if(active&&(identity(cmd)!==identity(active.data)||cmd.kind!==active.data.kind))return workpaperConflict('Retain the identity and transaction kind of this original billing line.');},
  async relatedVisible(c,job,e){return (await target(c,job,e.data))?.data.evidence.kind!=='job_document';},
  async validateSource(c,now,job,sourceId,data){
    const t=await target(c,job,data,true);if(t?.data.evidence.kind==='job_document')requireGrant(now,'documents:read',job.branchId);
    const all=await activeLines(c,job,undefined,sourceId),id=sourceId??randomUUID(),synthetic={id,sourceId:id,jobId:job.id,branchId:job.branchId,customerId:job.customerId,revision:0,sha256:proposalHash(data),createdAt:'',data};
    all.push({source:billingSource(synthetic),targetKey:t?economic(t.data):null,privateProof:false});const {invalid}=billingGroups(all);
    if(invalid.has(economic(data)))return workpaperConflict('This posting would exceed or contradict the verified original and its other active reversals.');
  }});
export const billingSourceHistory=journal.history,billingSourcePreservation=journal.preservation,registerWipBillingSources=journal.register;
