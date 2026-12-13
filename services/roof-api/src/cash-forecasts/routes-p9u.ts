import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {ApiError} from '../domain/errors.js';
import {bankReviewMember} from '../bank-reviews/service.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {date,exact,id,type V} from './model.js';
import {bankEvidence} from './weekly-actual.js';

export function registerCashRoutes(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  app.get('/v1/cash-forecasts/bank-review-sources',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V;exact(q,['afterId','limit','weekStart'],[]);
    const limit=pageLimit(q.limit),week=q.weekStart?date(q.weekStart):null;
    const page=await withScope(pool,context(req),async c=>{
      const ctx=await bankReviewMember(c,context(req),'finance:read',false),items:V[]=[];
      let after=q.afterId?id(q.afterId):null;
      while(items.length<=limit){
        const rows=(await c.query(`SELECT r.id,v.id AS "versionId",v.snapshot_sha256 AS sha256
          FROM roof_ops.bank_review_record r JOIN roof_ops.bank_review_version v
          ON (v.tenant_id,v.entity_id,v.record_id,v.number)=(r.tenant_id,r.entity_id,r.id,r.effective_revision)
          WHERE r.state='accepted' AND ($1::uuid IS NULL OR r.id>$1) AND ($2::text IS NULL OR r.packet->>'startsOn'=$2)
          ORDER BY r.id LIMIT $3`,[after,week,limit+1])).rows;
        for(const row of rows){
          after=row.id;
          try{
            const source=await bankEvidence({ctx,c,plan:null,history:[]},row,false);
            items.push({...row,label:source.accountLabel+' · '+source.startsOn+' – '+source.endsOn,startsOn:source.startsOn,endsOn:source.endsOn});
          }catch(error){if(!(error instanceof ApiError&&error.status===403))throw error;}
          if(items.length>limit)break;
        }
        if(rows.length<limit+1)break;
      }
      return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null};
    },true);
    return reply.send(page);
  });
}
