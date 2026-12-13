import type {FastifyInstance, FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant, uuidPattern, type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {disbursementMember} from '../disbursements/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {customerRetainageAging} from './customer-retainage-aging.js';
import {subcontractRetainageAging} from '../disbursements/subcontract-retainage-aging.js';

type Bucket = {heldCents:string};
type Register = {totalHeldCents:string; buckets:Bucket[]; positions:{
  jobId:string; heldCents:string; buckets:Bucket[]; items:{remainingCents:string}[]
}[]};

export function checkRegister(report:Register, jobId:string) {
  const equal = (amounts:string[], total:string) =>
    amounts.reduce((sum, amount) => sum + BigInt(amount), 0n) === BigInt(total);
  const consistent = equal(report.buckets.map(b=>b.heldCents),report.totalHeldCents)
    && equal(report.positions.map(p=>p.heldCents),report.totalHeldCents)
    && report.positions.every(p=>p.jobId===jobId
      && equal(p.items.map(item=>item.remainingCents),p.heldCents)
      && equal(p.buckets.map(b=>b.heldCents),p.heldCents));
  if (!consistent) throw new ApiError('RETAINAGE_RECONCILIATION_FAILED',409,'The retainage details do not reconcile to the report totals.');
}

export function registerRetainageReconciliation(app:FastifyInstance,pool:Pool,
  guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  app.get('/v1/contracts/:id/retainage-reconciliation',{preHandler:guard},async (request,reply)=>{
    const {id} = request.params as {id:string};
    const q = request.query as Record<string,unknown>;
    if (!uuidPattern.test(id) || Object.keys(q).length!==1 || typeof q.asOf!=='string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(q.asOf)) throw new ApiError('INVALID_REQUEST',400,'Select a valid contract and cutoff date.');
    const asOf=q.asOf;
    const ctx=context(request);
    requireGrant(ctx,'disbursements:export');
    const result=await withScope(pool,ctx,async c=>{
      const current=await disbursementMember(c,ctx,'disbursements:export',false);
      const customer=await customerRetainageAging(c,current,id,asOf);
      const subcontractor=await subcontractRetainageAging(c,current,asOf,customer.jobId);
      checkRegister(customer,customer.jobId);
      checkRegister(subcontractor,customer.jobId);
      const evidence={format:'roofus.retainage-reconciliation.v1',asOf,contractId:id,
        jobId:customer.jobId,branchId:customer.branchId,customer,subcontractor};
      return {...evidence,sha256:proposalHash(evidence)};
    },'repeatable-read');
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
