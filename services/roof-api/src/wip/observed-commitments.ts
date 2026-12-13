import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperConflict,workpaperCorrupt} from './contract-facts.js';
import {workpaperToday} from './policy-reviews.js';
import {costCategories} from './recognition-policies.js';
import {reviewedJobSources} from './reviewed-job-sources.js';

export const commitmentTable='roof_ops.wip_commitment_source_event';
const fields=['sourceSystem','accountReference','vendorName','reference','lineReference','kind','category','commitmentDate','asOfDate','committedCents','remainingCents','description','evidence','reason'];
const pick=(cmd:V)=>Object.fromEntries(fields.map(k=>[k,cmd[k]]));
const economic=(d:V)=>proposalHash([payeeKey(d.vendorName),payeeKey(d.reference),payeeKey(d.lineReference),d.kind]);
const identity=(d:V)=>proposalHash([payeeKey(d.sourceSystem),payeeKey(d.accountReference),economic(d)]);
const money=(v:unknown)=>typeof v==='string'&&/^(0|[1-9]\d{0,14})$/.test(v);
function input(p:V):V{
  const shared=['action','expectedRevision','expectedSha256'],h=headPin(p);
  if(p.action==='review_commitment'){exact(p,[...shared,'decision','reason']);if(!['verify','return'].includes(p.decision))return bad('Choose a verification decision.');
    return {action:p.action,...h,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the independent commitment review')};}
  exact(p,[...shared,...fields]);if(p.action!=='record_commitment'||!['purchase_order','subcontract'].includes(p.kind)||!costCategories.includes(p.category)||
    !money(p.committedCents)||!money(p.remainingCents)||BigInt(p.remainingCents)>BigInt(p.committedCents)||!h.expectedRevision&&p.reason!==null)return bad('Enter the original committed amount and the remaining balance in whole cents.');
  const commitmentDate=sourceDay(p.commitmentDate),asOfDate=sourceDay(p.asOfDate);if(asOfDate<commitmentDate)return bad('The outstanding balance date must be on or after the actual commitment.');
  return {action:p.action,...h,sourceSystem:wording(p.sourceSystem,100,'the original source system'),accountReference:wording(p.accountReference,160,'the original company or account'),
    vendorName:wording(p.vendorName,200,'the named vendor or subcontractor'),reference:wording(p.reference,160,'the original instrument number'),lineReference:wording(p.lineReference,100,'the printed line reference'),
    kind:p.kind,category:p.category,commitmentDate,asOfDate,committedCents:p.committedCents,remainingCents:p.remainingCents,description:sourceParagraph(p.description,1000,'the commitment or remaining work'),
    evidence:evidence(p.evidence),reason:h.expectedRevision?wording(p.reason,500,'the reason for the updated commitment'):null};
}
export function commitmentSource(e:V):V{
  const d=e.data;return {sourceKind:'external_commitment',id:e.id,sourceId:e.sourceId,revision:e.revision,sha256:e.sha256,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,
    sourceSystem:d.sourceSystem,accountReference:d.accountReference,vendorName:d.vendorName,reference:d.reference,lineReference:d.lineReference,kind:d.kind,category:d.category,
    commitmentDate:d.commitmentDate,asOfDate:d.asOfDate,committedCents:d.committedCents,remainingCents:d.remainingCents,economicKey:economic(d),verifiedAt:e.createdAt,
    bookStatus:'reviewed_commitment',eligibleForForecast:true,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/commitments/'+e.sourceId+'/revisions/'+e.revision};
}
const journal=reviewedJobSources({table:commitmentTable,path:'commitments',recordAction:'record_commitment',input,pick,sourceKey:identity,project:commitmentSource,
  validateObservation(cmd,active){
    if(cmd.asOfDate>workpaperToday())return bad('Use the actual commitment balance date through today.');
    if(active&&(identity(active.data)!==identity(cmd)||cmd.commitmentDate!==active.data.commitmentDate))return workpaperConflict('Keep the original document line identity and issuance date when recording a new balance.');
  }});
export const commitmentHistory=journal.history,commitmentPreservation=journal.preservation,registerCommitments=journal.register;
export function groupCommitments(rows:V[]){
  const groups=new Map<string,V[]>();for(const row of rows){const members=groups.get(row.economicKey)??[];members.push(row);groups.set(row.economicKey,members);}
  return [...groups].sort(([a],[b])=>a.localeCompare(b)).map(([key,group])=>{
    const reports=group.sort((a,b)=>b.asOfDate.localeCompare(a.asOfDate)||a.sourceId.localeCompare(b.sourceId)),dated=reports.filter(r=>r.asOfDate===reports[0]!.asOfDate);
    const consistent=new Set(dated.map(r=>JSON.stringify([r.committedCents,r.remainingCents,r.category,r.commitmentDate]))).size===1;
    return {key,status:consistent?'available':'conflict',source:consistent?reports[0]:null,reports};});
}
export async function datedCommitments(c:PoolClient,now:RequestContext,job:V,cutoff:string){
  const heads=(await c.query('SELECT DISTINCT ON (source_id) source_id,revision,document_version_id FROM '+commitmentTable+
    " WHERE job_id=$1 AND event->>'status'='verified' AND event#>>'{data,asOfDate}'<=$2 ORDER BY source_id,event#>>'{data,asOfDate}' DESC,revision DESC",[job.id,cutoff])).rows;
  const rows:V[]=[];let restricted=false;
  for(const r of heads){
    if(r.document_version_id&&!now.grants.includes('documents:read')){restricted=true;continue;}
    const e=(await commitmentHistory(c,job,r.source_id,r.revision)).at(-1)?.event;
    if(!e||e.status!=='verified'||e.data.asOfDate>cutoff)return workpaperCorrupt();rows.push(commitmentSource(e));
  }
  return {items:groupCommitments(rows),restricted,scope:{external:now.grants.includes('documents:read')?'available':'restricted'}};
}
