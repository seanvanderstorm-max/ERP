import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../../auth/context.js';
import {bad,id,type V} from '../../claims/amendment-base.js';
import {requestKey} from '../../claims/customer-amendments.js';
import {pageLimit} from '../../claim-collections/collection-job-journal.js';
import {withScope} from '../../db/scope.js';
import {exact} from '../../estimates/calculation.js';
import {conflict,countReview,countWrite,stockBranch} from '../count-journal.js';
import {assign,blindTask,mine,observed,worker} from './blind.js';
import {registerJobIntake} from './stock-job-intake.js';
import {registerReceiptLines} from './intake.js';
import {registerAgreementSources} from './agreement-sources.js';
import {registerOverdue} from './pick-report.js';
import {registerJobPickList} from './picking.js';
import {registerTransit} from './transit-report.js';
import {definitions} from './catalog.js';
import {registerCloseVerification} from './close-routes.js';
import {registerEquipmentHandoffs} from './equipment-handoff-routes.js';
import {registerCompanyEquipmentCosts} from './company-equipment-costs.js';
import {registerRentalExposure} from './rental-routes.js';
import {registerEquipmentMaintenance} from './maintenance-routes.js';
import {registerEquipmentMeters} from './meter-routes.js';
import {registerEquipmentBookings} from './booking-routes.js';
import {registerEquipment} from './equipment-routes.js';
import {visible} from './common.js';
import {closeOperations,mayReadClose} from './close-read-scope.js';
import {ApiError} from '../../domain/errors.js';
import {history,notFound,submit,table} from './journal.js';

function pagination(q:V){return {after:q.afterId===undefined?null:id(q.afterId),limit:pageLimit(q.limit)};}
const path='/v1/branches/:branchId/inventory-operations';
export function registerInventoryOperations(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const opts={preHandler:guard};
  registerCloseVerification(app,pool,guard,context);
  registerEquipmentHandoffs(app,pool,guard,context);
  registerCompanyEquipmentCosts(app,pool,guard,context);
  registerRentalExposure(app,pool,guard,context);
  registerEquipmentMaintenance(app,pool,guard,context);
  registerEquipmentMeters(app,pool,guard,context);
  registerEquipmentBookings(app,pool,guard,context);
  registerEquipment(app,pool,guard,context);
  registerReceiptLines(app,pool,guard,context);
  registerAgreementSources(app,pool,guard,context);
  registerJobIntake(app,pool,guard,context);
  registerOverdue(app,pool,guard,context);
  registerJobPickList(app,pool,guard,context);
  registerTransit(app,pool,guard,context);
  app.get(path+'/forms',opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId);exact(req.query as V,[]);
    const forms=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId);
      const canReadClose=await mayReadClose(c,now);
      return definitions.filter(d=>visible(now,d.action)&&(!closeOperations.has(d.action)||canReadClose)&&(!d.actionGrants||d.actionGrants.every(g=>now.grants.includes(g)))&&now.grants.includes(d.review?countReview:countWrite)).map(({phase,action,title,fields})=>({phase,action,title,fields}));
    },true);
    return reply.header('Cache-Control','private, no-store').send({forms});
  });
  app.get(path+'/members',opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['afterId','limit'],[]);
    const {after,limit}=pagination(q),result=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId);
      if(!now.grants.includes(countWrite))return {items:[],nextAfterId:null};
      const rows=(await c.query('SELECT id FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND $3=ANY(branch_ids) AND disabled_at IS NULL AND id<>$4 '+
        'AND ($5::uuid IS NULL OR id>$5) ORDER BY id LIMIT $6',[now.tenantId,now.entityId,branchId,now.subject,after,limit+1])).rows;
      const items=rows.slice(0,limit).map(r=>({id:r.id,label:'Warehouse member '+r.id.slice(-8)}));
      return {items,nextAfterId:rows.length>limit?items.at(-1)!.id:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(path,opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['afterId','limit','action','status'],[]);
    const {after,limit}=pagination(q);
    for(const v of [q.action,q.status])if(v!==undefined&&(typeof v!=='string'||!/^[a-z_]{1,80}$/.test(v)))return bad('Choose a valid inventory record filter.');
    const result=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId),canReadClose=await mayReadClose(c,now),allowed=definitions.filter(d=>visible(now,d.action)&&(!closeOperations.has(d.action)||canReadClose)).map(d=>d.action);
      const rows=(await c.query('SELECT record_id FROM (SELECT DISTINCT ON (record_id) record_id,status FROM '+table+
        ' WHERE branch_id=$1 AND ($2::uuid IS NULL OR record_id>$2) AND ($3::text IS NULL OR operation=$3) AND operation=ANY($6::text[]) ORDER BY record_id,revision DESC) heads '+
        'WHERE ($4::text IS NULL OR status=$4) ORDER BY record_id LIMIT $5',[branchId,after,q.action??null,q.status??null,limit+1,allowed])).rows;
      const items=[];
      for(const row of rows.slice(0,limit))items.push((await history(c,branchId,row.record_id)).at(-1)!.event);
      return {items,nextAfterId:rows.length>limit?items.at(-1)!.recordId:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(path+'/:recordId',opts,async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),recordId=id(p.recordId);exact(req.query as V,[]);
    const result=await withScope(pool,context(req),async c=>{
      const now=await stockBranch(c,context(req),branchId);
      const items=(await history(c,branchId,recordId)).map(r=>r.event);
      if(!items.length||!visible(now,items[0]!.operation))return notFound();
      if(closeOperations.has(items[0]!.operation)&&!await mayReadClose(c,now))return notFound();
      return {items,latest:items.at(-1)};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path,opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),cmd=req.body as V,key=requestKey(req);
    exact(req.query as V,[]);exact(cmd,['action','data']);
    const def=definitions.find(d=>d.action===cmd.action);
    if(!def)return bad('Choose an available inventory operation.');
    exact(cmd.data,def.fields.map(f=>f.key));
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await stockBranch(c,context(req),branchId,def.review?countReview:countWrite),env={c,ctx,branchId};
      if(!visible(ctx,def.action)||def.actionGrants?.some(g=>!ctx.grants.includes(g)))throw new ApiError('FORBIDDEN',403,'Permission denied');
      return submit(env,cmd,key,def.phase,()=>def.execute(env,cmd.data));
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
  app.get(path+'/mine',opts,async(req,reply)=>{
    const branchId=id((req.params as V).branchId),q=req.query as V;exact(q,['afterId','limit'],[]);
    const {after,limit}=pagination(q),result=await withScope(pool,context(req),async c=>{
      const ctx=await worker(c,context(req),branchId,false);
      const rows=(await c.query('SELECT record_id FROM '+table+' WHERE branch_id=$1 AND assigned_to=$2 AND revision=1 AND operation=$3 '+
        'AND ($4::uuid IS NULL OR record_id>$4) ORDER BY record_id LIMIT $5',[branchId,ctx.subject,assign.action,after,limit+1])).rows;
      const items=[];
      for(const row of rows.slice(0,limit)){
        const events=await history(c,branchId,row.record_id);
        items.push(blindTask(events[0]!.event,events.at(-1)!.event));
      }
      return {items,nextAfterId:rows.length>limit?items.at(-1)!.id:null};
    },true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path+'/mine/:recordId',opts,async(req,reply)=>{
    const p=req.params as V,branchId=id(p.branchId),recordId=id(p.recordId),data=observed(req.body as V),key=requestKey(req);
    exact(req.query as V,[]);
    const result=await withScope(pool,context(req),async c=>{
      const ctx=await worker(c,context(req),branchId,true),env={c,ctx,branchId};
      const authorized=await mine(env,recordId);
      const response=await submit(env,{action:'observe_blind_recount',recordId,data},key,'P8D',async()=>{
        const first=(await mine(env,recordId)).at(-1)!.event;
        if(first.status!=='assigned')return conflict('This blind recount already has an observation.');
        const sourceDate=(await c.query('SELECT count_date::text AS day FROM roof_ops.stock_count_event WHERE branch_id=$1 AND stock_id=$2 AND revision=$3',
          [branchId,first.stockId,first.data.sourceRevision])).rows[0]?.day;
        if(!sourceDate||data.countDate<sourceDate)return bad('Choose an observation date on or after the assigned count.');
        return {prior:first,status:'observed',data:{observation:data},result:{summary:'Blind recount recorded for '+first.result.stock.itemCode+'.'}};
      });
      return {task:blindTask(authorized[0]!.event,response.event),replayed:response.replayed};
    });return reply.code(result.replayed?200:201).header('Cache-Control','private, no-store').send(result);
  });
}
