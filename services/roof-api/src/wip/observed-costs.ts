import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,evidence,headPin,wording,type V} from '../claims/amendment-base.js';
import {sourceParagraph} from '../claim-collections/mortgage-draws.js';
import {payeeKey,sourceDay} from '../claim-collections/mortgage-endorsements.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {workpaperCorrupt} from './contract-facts.js';
import {nativeCostEconomicKey} from './native-cost-sources.js';
import {workpaperToday} from './policy-reviews.js';
import {costCategories} from './recognition-policies.js';
import {reviewedJobSources,sourceVisible} from './reviewed-job-sources.js';

export const observedCostTable='roof_ops.wip_cost_source_event';
const fields=['sourceSystem','accountReference','vendorName','reference','lineReference','evidenceKind','category','serviceDate','accountingDate','amountCents','description','evidence','reason'];
const pick=(cmd:V)=>Object.fromEntries(fields.map(k=>[k,cmd[k]]));
const economic=(d:V)=>nativeCostEconomicKey(d.vendorName,d.reference,d.lineReference,d.evidenceKind);
const sourceKey=(d:V)=>proposalHash([payeeKey(d.sourceSystem),payeeKey(d.accountReference),economic(d)]);
export const costSourceVisible=sourceVisible;
function input(p:V):V{
  const shared=['action','expectedRevision','expectedSha256'],head=headPin(p);
  if(p.action==='record_cost'){
    exact(p,[...shared,...fields]);
    if(!['invoice','credit','expense'].includes(p.evidenceKind)||!costCategories.includes(p.category)||typeof p.amountCents!=='string'||!/^(-?[1-9]\d{0,14})$/.test(p.amountCents)||
      p.evidenceKind==='credit'&&BigInt(p.amountCents)>=0n||!head.expectedRevision&&p.reason!==null)return bad('Enter the signed job cost in whole cents and select its category and source type. Credits reduce cost.');
    return {action:p.action,...head,sourceSystem:wording(p.sourceSystem,100,'the actual source system'),accountReference:wording(p.accountReference,160,'the chart or accounting file identifier'),
      vendorName:wording(p.vendorName,200,'the vendor or payee'),reference:wording(p.reference,160,'the original document reference'),lineReference:wording(p.lineReference,100,'the printed line reference'),
      evidenceKind:p.evidenceKind,category:p.category,serviceDate:p.serviceDate===null?null:sourceDay(p.serviceDate),accountingDate:sourceDay(p.accountingDate),amountCents:p.amountCents,
      description:sourceParagraph(p.description,1000,'the actual cost description'),evidence:evidence(p.evidence),reason:head.expectedRevision?wording(p.reason,500,'the reason for the cost correction'):null};
  }
  exact(p,[...shared,'decision','reason']);if(p.action!=='review_cost'||!['verify','return'].includes(p.decision))return bad('Choose an independent cost review decision.');
  return {action:p.action,...head,decision:p.decision,reason:sourceParagraph(p.reason,1000,'the review basis')};
}
export function externalCostRow(e:V):V{
  const d=e.data;
  return {sourceKind:'external_cost',id:e.id,sourceId:e.sourceId,revision:e.revision,sha256:e.sha256,jobId:e.jobId,branchId:e.branchId,customerId:e.customerId,
    vendorName:d.vendorName,reference:d.reference,lineReference:d.lineReference,evidenceKind:d.evidenceKind,category:d.category,amountCents:d.amountCents,
    serviceDate:d.serviceDate,accountingDate:d.accountingDate,economicKey:economic(d),sourceSystem:d.sourceSystem,accountReference:d.accountReference,
    bookStatus:'externally_recorded',verifiedAt:e.createdAt,apiPath:'/v1/jobs/'+e.jobId+'/wip-workpaper/cost-sources/'+e.sourceId+'/revisions/'+e.revision};
}
export async function externalCostRows(c:PoolClient,now:RequestContext,job:V,cutoff:string,afterDate?:string){
  const ids=(await c.query('SELECT * FROM (SELECT DISTINCT ON (source_id) source_id,revision,document_version_id,event FROM '+observedCostTable+
    " WHERE job_id=$1 AND event->>'status'='verified' ORDER BY source_id,revision DESC) heads WHERE event#>>'{data,accountingDate}'<=$2 AND ($3 OR document_version_id IS NULL) "+
    "AND ($4::text IS NULL OR event#>>'{data,accountingDate}'>$4) ORDER BY source_id",[job.id,cutoff,now.grants.includes('documents:read'),afterDate??null])).rows;
  const items:V[]=[];for(const row of ids){const e=(await observedCostHistory(c,job,row.source_id,row.revision)).at(-1)?.event??workpaperCorrupt();if(e.status!=='verified'||!costSourceVisible(now,e)||e.data.accountingDate>cutoff)return workpaperCorrupt();items.push(externalCostRow(e));}return items;
}

const sources=reviewedJobSources({table:observedCostTable,path:'cost-sources',recordAction:'record_cost',input,pick,sourceKey,project:externalCostRow,
  validateObservation(cmd){if(cmd.accountingDate>workpaperToday()||cmd.serviceDate!==null&&cmd.serviceDate>workpaperToday())return bad('Use actual accounting and service dates through today.');}});
export const observedCostHistory=sources.history,costSourcePreservation=sources.preservation,registerObservedCosts=sources.register;
