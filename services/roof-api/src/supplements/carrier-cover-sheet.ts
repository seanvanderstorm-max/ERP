import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {proposalHash} from '../proposals/presentation.js';
import {packageEditionAt} from './package-editions.js';
import {supplementPackageSource} from './package-preview.js';
import {editionDecision} from './package-reviews.js';

export function registerCarrierCoverSheet(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/supplements/:id/package-editions/:revision/cover-sheet',{preHandler:guard},async(request,reply)=>{
    const {id,revision}=request.params as {id:string;revision:string};
    if(!uuidPattern.test(id)||!/^[1-9]\d{0,9}$/.test(revision)||Number(revision)>2147483647||Object.keys(request.query as object).length)
      throw new ApiError('INVALID_REQUEST',400,'Select a valid supplement and edition.');
    const supplementId=id.toLowerCase(),editionNumber=Number(revision);
    const ctx=context(request),result=await withScope(pool,ctx,async c=>{
      // Rechecking the live package enforces current membership, branch and source access.
      const source=await supplementPackageSource(c,ctx,supplementId);
      const edition=await packageEditionAt(c,supplementId);
      if(!edition||editionNumber>edition.revision)throw new ApiError('NOT_FOUND',404,'Package edition not found.');
      if(edition.revision!==editionNumber||edition.sourceSha256!==source.sourceSha256)
        throw new ApiError('EDITION_CHANGED',409,'Review the current edition before preparing a carrier cover sheet.');
      const approval=await editionDecision(c,supplementId,edition.id);
      if(!approval||approval.decision!=='approve'||approval.editionSha256!==edition.sha256||approval.sourceSha256!==edition.sourceSha256||
        approval.actor===edition.actor)throw new ApiError('APPROVAL_REQUIRED',409,'A current independent approval is required for a carrier cover sheet.');
      const report=edition.report;
      // Build a carrier-facing projection explicitly; new internal packet fields must never appear automatically.
      const coverSheet={carrier:report.claim.carrier,claimReference:report.claim.claimReference,supplementTitle:report.supplement.title,
        supplementReference:report.supplement.reference,jobNumber:report.job.number,editionNumber,requestedCents:report.supplement.requestedCents,currency:'USD'};
      const binding={supplementId,editionId:edition.id,editionRevision:editionNumber,editionSha256:edition.sha256,
        reviewId:approval.id,reviewSha256:approval.sha256,sourceSha256:edition.sourceSha256};
      return {coverSheet,sha256:proposalHash(coverSheet),binding};
    },true);
    return reply.header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff').send(result);
  });
}
