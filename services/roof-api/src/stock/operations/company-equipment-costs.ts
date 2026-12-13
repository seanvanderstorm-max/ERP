import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../../auth/context.js';
import {date,id,type V} from '../../claims/amendment-base.js';
import {withScope} from '../../db/scope.js';
import {ApiError} from '../../domain/errors.js';
import {exact} from '../../estimates/calculation.js';
import {financeMember} from '../../finance/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {table} from './journal.js';
import {rentalCharge,expenseCharge,externalAccess} from './p8cd.js';
import {internalCharge} from './p8cf.js';
import {recovery} from './p8cg.js';

export function registerCompanyEquipmentCosts(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/branches/:branchId/equipment/company-costs',{preHandler:guard},async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['cutoff']);const cutoff=date(q.cutoff);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await financeMember(c,context(req),'finance:read',false);
      for(const g of ['material-receipts:read',...externalAccess])requireGrant(ctx,g,branchId);
      const types=[rentalCharge,expenseCharge,internalCharge,recovery],counts={rental:0,expense:0,charge:0,recovery:0};
      let external=0n,internal=0n,offset=0n,after:string|null=null;
      for(;;){
        const {rows}: {rows:V[]}=await c.query('SELECT record_id,event,event_sha256 FROM '+table+
          " WHERE branch_id=ANY($1::uuid[]) AND operation=ANY($2::text[]) AND revision=1 AND event#>>'{result,effectiveDate}'<=$3 AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT 250",
          [ctx.branchIds,types,cutoff,after]);
        for(const row of rows){
          const e=row.event,r=e.result;
          if(proposalHash(e)!==row.event_sha256)throw new ApiError('INVENTORY_INTEGRITY',503,'The saved equipment cost could not be verified.');
          if(e.operation===recovery){counts.recovery++;offset+=BigInt(r.internalRecoveryCents);}
          else if(e.operation===internalCharge){counts.charge++;internal+=BigInt(r.internalCents);}
          else{counts[e.operation===rentalCharge?'rental':'expense']++;external+=BigInt(r.externalCents);}
        }
        if(rows.length<250)break;
        after=rows.at(-1)!.record_id;
      }
      return {cutoff,currency:'USD',counts,externalCents:String(external),internalChargesCents:String(internal),jobChargesCents:String(external+internal),
        internalRecoveryCents:String(offset),companyNetCents:String(external+internal+offset),unpairedInternalCents:String(internal+offset)};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
}
