import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {sourceReviewReasons} from '../claims/carrier-estimate.js';
import {claimRetained} from '../claims/service.js';
import {worksheetEvent} from '../claims/variance-worksheet.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {packageCoverage,retainedPackageSource} from './package-preview.js';
import {supplementMember,supplementRetained,supplementRow} from './service.js';
import {worksheetLinksManifest} from './worksheet-links.js';

type V=Record<string,any>;
const corrupt=():never=>{throw new ApiError('PACKAGE_DISCREPANCY_INTEGRITY',503,'The selected package lines could not be verified.');};
const pin=(event:V)=>({id:event.id,revision:event.revision,sha256:event.sha256});

export function registerPackageDiscrepancies(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/supplements/:id/package-preview/discrepancies',{preHandler:guard},async(request,reply)=>{
    const id=(request.params as {id:string}).id.toLowerCase(),ctx=context(request),q=request.query as V;
    exact(q,['sourceSha256','editionRevision'],['sourceSha256']);
    if(!uuidPattern.test(id)||typeof q.sourceSha256!=='string'||!/^[0-9a-f]{64}$/.test(q.sourceSha256)||
      q.editionRevision!==undefined&&(typeof q.editionRevision!=='string'||!/^[1-9]\d{0,9}$/.test(q.editionRevision)||Number(q.editionRevision)>2147483647))
      throw new ApiError('INVALID_REQUEST',400,'Select a supplement preview or a saved package edition and its checksum.');
    const result=await withScope(pool,ctx,async c=>{
      const now=await supplementMember(c,ctx,'supplements:read',false),{r:s,job,claim}=await supplementRow(c,now,id,'supplements:read',false);
      const edition=q.editionRevision===undefined?null:await packageEditionAt(c,id,Number(q.editionRevision));
      if(q.editionRevision!==undefined&&!edition)throw new ApiError('NOT_FOUND',404,'The saved package edition was not found.');
      const {worksheetLinks,worksheetReversals}=await worksheetLinksManifest(c,[s.branchId],new Map([[id,s]]),s.claimId,id);
      const counts=edition?.report.coverage,links=counts?worksheetLinks.filter(({event})=>event.revision<=counts.linkCount):worksheetLinks;
      const reversals=counts?worksheetReversals.filter(({event})=>event.correctionRevision<=counts.reversalCount):worksheetReversals;
      const coverage=packageCoverage(edition?{data:{requestedCents:edition.report.supplement.requestedCents}}:s,links,reversals);
      if(counts&&(reversals.some(({event})=>event.afterLinkRevision>counts.linkCount)||proposalHash(coverage)!==proposalHash(counts)))return corrupt();
      const sourceSha256=edition?.sourceSha256??(await retainedPackageSource(c,s,await supplementRetained(c,s),claim,await claimRetained(c,claim),job,coverage)).sourceSha256;
      if(sourceSha256!==q.sourceSha256)throw new ApiError('REVISION_CONFLICT',409,'The package preview changed. Refresh the package before reading its sources.');
      const byLink=new Map(links.map(({event})=>[event.id,{event,lines:new Map<string,V>(event.lines.map((line:V)=>[line.code,line]))}]));
      const worksheets=new Map<number,V>(),items=[];
      for(const selected of coverage.activeLines){
        const entry=byLink.get(selected.linkId),line=entry?.lines.get(selected.code);
        if(!entry||!line||line.differenceCents!==selected.amountCents)return corrupt();
        let worksheet=worksheets.get(selected.worksheetRevision);
        if(!worksheet){
          worksheet=await worksheetEvent(c,s.claimId,selected.worksheetRevision)??undefined;
          if(!worksheet||worksheet.status!=='approved'||worksheet.jobId!==s.jobId||worksheet.branchId!==s.branchId)return corrupt();
          worksheets.set(worksheet.revision,worksheet);
        }
        if(worksheet.sha256!==selected.worksheetSha256)return corrupt();
        items.push({key:line.code,link:pin(entry.event),worksheet:pin(worksheet),carrierSource:worksheet.carrier,contractorSource:worksheet.contractor,
          line,reviewReasons:sourceReviewReasons(line as Parameters<typeof sourceReviewReasons>[0])});
      }
      return {sourceSha256,edition:edition?pin(edition):null,items,financialEffect:'none'};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
