import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {determinationAllocation} from '../supplements/determination-allocations.js';
import {packageEditionAt} from '../supplements/package-editions.js';
import {packageSubmissionById} from '../supplements/package-submissions.js';
import {determinationAt} from '../supplements/submission-determinations.js';
import {latestLifecycle} from '../supplements/submission-lifecycle.js';
import {corrupt,type V} from './amendment-base.js';
import {decisionAt} from './amendment-decisions.js';
import {instrumentState} from './amendment-instruments.js';
import {pinEvent} from './amendment-replacement.js';
import {amendmentAccess,amendmentAt,amendmentTable,checkedAmendment} from './customer-amendments.js';
import {claimId} from './carrier-estimate.js';

const sum=(rows:V[],value:(x:V)=>string|undefined|null)=>String(rows.reduce((n,r)=>n+BigInt(value(r)??'0'),0n));
const key=(linkId:string|null,code:string|null)=>JSON.stringify([linkId,code]);
const editionPin=(e:V)=>({...pinEvent(e),supplementId:e.supplementId,title:e.report.supplement.title});
function determined(d:V){
  return {...pinEvent(d),submissionId:d.submissionId,decision:d.decision,approvedCents:d.approvedCents,requestedCents:d.requestedCents,
    determinationDate:d.determinationDate,sourceReference:d.sourceReference};
}
export async function authorityReconciliation(c:PoolClient,claim:V,job:V){
  const heads=(await c.query('SELECT DISTINCT ON (amendment_id) * FROM '+amendmentTable+' WHERE claim_id=$1 ORDER BY amendment_id,revision DESC',[claim.id])).rows;
  const amendments:V[]=[],sources=new Map<string,{edition:V;amendments:V[];submission:V|null}>();
  const sourceFor=(e:V)=>{
    if(e.claimId!==claim.id||e.jobId!==job.id||e.branchId!==job.branchId)return corrupt();
    let source=sources.get(e.id);if(!source){source={edition:e,amendments:[],submission:null};sources.set(e.id,source);}
    return source;
  };
  for(const row of heads){
    const a=await checkedAmendment(c,row);if(a.claimId!==claim.id||a.jobId!==job.id||a.branchId!==job.branchId)return corrupt();
    const d=await decisionAt(c,claim.id,a.amendmentId),state=d?.decisionStatus==='signed'?await instrumentState(c,a):null;
    const e=state?.edition??await packageEditionAt(c,a.supplementEdition.supplementId,a.supplementEdition.revision);
    if(!e||e.sha256!==a.supplementEdition.sha256)return corrupt();
    const p=a.action==='review'?await amendmentAt(c,claim.id,a.amendmentId,a.review.reviewedRevision):a.action==='price'?a:null;
    if(a.action==='review'&&(!p||p.sha256!==a.review.reviewedSha256))return corrupt();
    const proposed=p?{...pinEvent(p),...p.pricing.totals}:null;
    const entry={amendmentId:a.amendmentId,title:a.title,revision:a.revision,sha256:a.sha256,proposed,supplementEdition:editionPin(e),
      decisionStatus:d?.decisionStatus??'pending',effectiveAuthority:state?.effective??null,latestAuthority:state?.latestAuthority??null,pendingInstrument:state?.pending??null};
    amendments.push(entry);sourceFor(e).amendments.push(entry);
  }
  // A carrier can authorize a supplement before the company has prepared any customer amendment.
  const submissions=(await c.query('SELECT id,supplement_id FROM roof_ops.supplement_package_submission WHERE claim_id=$1 ORDER BY supplement_id,revision',[claim.id])).rows;
  for(const raw of submissions){
    const s=await packageSubmissionById(c,raw.supplement_id,raw.id),e=await packageEditionAt(c,s.supplementId,s.editionRevision);
    if(!e||s.editionId!==e.id||s.editionSha256!==e.sha256||s.claimId!==claim.id||s.jobId!==job.id||s.branchId!==job.branchId)return corrupt();
    const source=sourceFor(e);if(source.submission)return corrupt();source.submission=s;
  }
  const carrierSources:V[]=[],lastDecided=new Map<string,V>();
  const ordered=[...sources.values()].sort((a,b)=>a.edition.supplementId.localeCompare(b.edition.supplementId)||a.edition.revision-b.edition.revision);
  for(const source of ordered){
    const e=source.edition,s=source.submission,d=s?await determinationAt(c,s.id):null,lifecycle=s?await latestLifecycle(c,s.id):null;
    if(d&&(d.editionId!==e.id||d.editionSha256!==e.sha256||d.supplementId!==e.supplementId||d.claimId!==claim.id||d.jobId!==job.id||d.branchId!==job.branchId))return corrupt();
    const breakdown=d?await determinationAllocation(c,d,e):null,signed=new Map<string,bigint>();
    for(const a of source.amendments)for(const r of a.effectiveAuthority?.sourceAllocations??[]){
      const id=key(r.linkId,r.code);signed.set(id,(signed.get(id)??0n)+BigInt(r.amountCents));
    }
    let matched=0n;
    for(const line of breakdown?.lines??[]){
      const signedAmount=signed.get(key(line.linkId,line.code))??0n,approved=BigInt(line.approvedCents);
      matched+=approved<signedAmount?approved:signedAmount;
    }
    const decision=d?determined(d):null;
    const record={supplementEdition:editionPin(e),determination:decision,amendmentIds:source.amendments.map(a=>a.amendmentId),
      submissionStatus:s?lifecycle?.status??'active':null,includedInTotals:false,lineBreakdownStatus:breakdown?'itemized':d?'unitemized':'no_determination',
      lineBreakdown:breakdown?pinEvent(breakdown):null,customerSignedAllocationCents:String([...signed.values()].reduce((n,v)=>n+v,0n)),
      matchedCarrierApprovalCents:d?String(matched):null,unmatchedCarrierApprovalCents:d?String(BigInt(d.approvedCents)-matched):null};
    carrierSources.push(record);if(d)lastDecided.set(e.supplementId,record);
  }
  // Editions of one supplement revise the same request. Keep earlier observations traceable without adding them twice.
  const current=[...lastDecided.values()];for(const v of current)v.includedInTotals=true;
  const customerSignedCents=sum(amendments,a=>a.effectiveAuthority?.netChangeCents);
  const body={claimId:claim.id,branchId:job.branchId,jobId:job.id,amendments,carrierSources,totals:{
    proposedCents:sum(amendments,a=>a.proposed?.netChangeCents),carrierApprovedCents:sum(current,s=>s.determination.approvedCents),customerSignedCents},
    handoff:{billingAuthorizedChangeCents:customerSignedCents,wipAuthorizedChangeCents:customerSignedCents,
      carrierApprovedOutsideSignedBasisCents:sum(current,s=>s.unmatchedCarrierApprovalCents),financialEffect:'none'}};
  return {...body,sha256:proposalHash(body)};
}
export function registerAuthorityReconciliation(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/claims/:id/customer-amendments/authority-reconciliation',{preHandler:guard},async(request,reply)=>{
    exact(request.query as V,[]);const ctx=context(request),id=claimId(request);
    const report=await withScope(pool,ctx,async c=>{
      const {r,job}=await amendmentAccess(c,ctx,id,false);return authorityReconciliation(c,r,job);
    },true);return reply.header('Cache-Control','private, no-store').send(report);
  });
}
