import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {claimRetained} from '../claims/service.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {mapRow} from '../records/repository.js';
import {evidenceRetained,evidenceSource} from '../supplement-evidence/service.js';
import {supplementMember,supplementRetained,supplementRow} from './service.js';
import {worksheetLinksManifest} from './worksheet-links.js';

type V=Record<string,any>;
async function coverageFor(c:PoolClient,s:V){
  const {worksheetLinks,worksheetReversals}=await worksheetLinksManifest(c,[s.branchId],new Map([[s.id,s]]),s.claimId,s.id);
  return packageCoverage(s,worksheetLinks,worksheetReversals);
}
export function packageCoverage(s:V,worksheetLinks:{event:V}[],worksheetReversals:{event:V}[]){
  const reversedIds=new Set(worksheetReversals.map(({event})=>event.linkId));
  const gross=worksheetLinks.reduce((sum,{event})=>sum+BigInt(event.coveredCents),0n);
  const reversed=worksheetReversals.reduce((sum,{event})=>sum+BigInt(event.coveredCents),0n);
  const activeLines=worksheetLinks.filter(({event})=>!reversedIds.has(event.id)).flatMap(({event})=>event.lines.map((line:V)=>({
    code:line.code,description:line.contractor?.description??line.carrier?.description,amountCents:line.differenceCents,
    linkId:event.id,linkRevision:event.revision,worksheetRevision:event.worksheet.revision,worksheetSha256:event.worksheet.sha256
  })));
  const active=gross-reversed,linkCount=worksheetLinks.length,reversalCount=worksheetReversals.length;
  return {status:linkCount===0?'unlinked':reversalCount===linkCount?'all_reversed':'linked',linkCount,reversalCount,
    grossLinkedCents:linkCount?String(gross):null,reversedCents:linkCount?String(reversed):null,activeLinkedCents:linkCount?String(active):null,
    remainingRequestedCents:String(BigInt(s.data.requestedCents)-active),activeLines,
    journalSha256:proposalHash({links:worksheetLinks.map(({event})=>event.sha256),corrections:worksheetReversals.map(({event})=>event.sha256)})};
}
export function packageEvidenceItem(e:V,version:V,sourceStale:boolean){
  return {id:e.id,versionId:version.id,revision:e.revision,sha256:version.snapshot_sha256,title:e.data.title,category:e.data.category,
    status:e.data.status,dueDate:e.data.dueDate,notes:e.data.notes,supplementRevision:e.source.supplementRevision,
    supplementVersionId:e.source.supplementVersionId,sourceStale};
}
async function evidenceFor(c:PoolClient,s:V){
  const {rows}=await c.query('SELECT * FROM roof_ops.supplement_evidence WHERE supplement_id=$1 AND branch_id=$2 ORDER BY id',[s.id,s.branchId]);
  const statusCounts={needed:0,gathering:0,obtained:0,not_needed:0},items=[];
  for(const raw of rows){
    const e=mapRow(raw) as V,version=await evidenceRetained(c,e),sourceStale=await evidenceSource(c,e,s);
    statusCounts[e.data.status as keyof typeof statusCounts]++;
    items.push(packageEvidenceItem(e,version,sourceStale));
  }
  return {count:items.length,statusCounts,items};
}
export function packageIdentities(s:V,current:V,claim:V,claimVersion:V){
  return {claim:{id:claim.id,versionId:claimVersion.id,revision:claim.revision,sha256:claimVersion.snapshot_sha256,carrier:claim.data.carrier,claimReference:claim.data.claimReference},
    supplement:{id:s.id,versionId:current.id,revision:s.revision,sha256:current.snapshot_sha256,title:s.data.title,reference:s.data.reference,
      description:s.data.description,status:s.data.status,requestedCents:s.data.requestedCents,responseCents:s.data.responseCents,
      observedDate:s.data.observedDate,claimRevision:s.source.claimRevision,claimVersionId:s.source.claimVersionId,sourceStale:claim.revision!==s.source.claimRevision}};
}
export async function retainedPackageSource(c:PoolClient,s:V,current:V,claim:V,claimVersion:V,job:V,coverage:ReturnType<typeof packageCoverage>){
  const evidence=await evidenceFor(c,s);
  const report={format:'roofus-supplement-package-v1',financialEffect:'none',delivery:'not_sent',
    job:{id:job.id,revision:job.revision,number:job.number,name:job.name,branchId:job.branchId},
    ...packageIdentities(s,current,claim,claimVersion),
    coverage,evidence};
  return {sourceSha256:proposalHash(report),report};
}
export async function supplementPackageSource(c:PoolClient,ctx:RequestContext,id:string){
  const now=await supplementMember(c,ctx,'supplements:read',false),{r:s,claim,job}=await supplementRow(c,now,id,'supplements:read',false);
  const current=await supplementRetained(c,s),claimVersion=await claimRetained(c,claim);
  return retainedPackageSource(c,s,current,claim,claimVersion,job,await coverageFor(c,s));
}
export function registerSupplementPackage(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/supplements/:id/package-preview',{preHandler:guard},async(request,reply)=>{
    const id=(request.params as {id:string}).id;
    if(!uuidPattern.test(id)||Object.keys(request.query as V).length)throw new ApiError('INVALID_REQUEST',400,'Select a valid supplement package.');
    const ctx=context(request),preview=await withScope(pool,ctx,async c=>{
      const source=await supplementPackageSource(c,ctx,id.toLowerCase());
      const clock=await c.query('SELECT transaction_timestamp() AS captured');
      return {capturedAt:clock.rows[0].captured.toISOString(),...source};
    },true);
    return reply.header('Cache-Control','private, no-store').send(preview);
  });
}
