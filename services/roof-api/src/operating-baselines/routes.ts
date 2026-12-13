import type {FastifyInstance, FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {bad,id, type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {baseline,catalog} from './report.js';
import {compareWeeks} from './comparison.js';
import {timeTarget} from './time-target.js';
import {weeklyRecordSummary} from './weekly-record-summary.js';
import {compareRecordWeeks} from './record-weeks.js';
import {recordMovement,movementWorksheet} from './record-movement.js';
import {targetHistory} from './target-history.js';
import {periodRecords} from './period-records.js';
import {personalTarget,savedTargets} from './personal-target.js';

export function registerBaselines(app: FastifyInstance,pool: Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext) {
  const path='/v1/branches/:branchId/operating-baselines';
  const preference=path+'/:measure/my-time-target';
  const records=path+'/:measure/target-history/periods/records';
  app.get(records+'/:recordId/weeks/:week',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks','group','afterRevision'],['day','minutes','weeks','group']);
    return reply.header('Cache-Control','private, no-store').send(await periodRecords(pool,context(req),id(p.branchId),p.measure,q,id(p.recordId),p.week));
  });
  app.get(records,{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks','group','after'],['day','minutes','weeks','group']);
    return reply.header('Cache-Control','private, no-store').send(await periodRecords(pool,context(req),id(p.branchId),p.measure,q));
  });
  app.get(records+'/:recordId',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks','group']);
    return reply.header('Cache-Control','private, no-store').send(await periodRecords(pool,context(req),id(p.branchId),p.measure,q,id(p.recordId)));
  });
  app.get(path+'/:measure/target-history/periods',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks'],['day','minutes','weeks']);
    return reply.header('Cache-Control','private, no-store').send(await targetHistory(pool,context(req),id(p.branchId),p.measure,q,'periods'));
  });
  app.get(path+'/:measure/target-history/recurring',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks','offset'],['day','minutes','weeks']);
    return reply.header('Cache-Control','private, no-store').send(await targetHistory(pool,context(req),id(p.branchId),p.measure,q,'recurring'));
  });
  app.get(path+'/:measure/target-history',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','weeks'],['day','minutes','weeks']);
    return reply.header('Cache-Control','private, no-store').send(await targetHistory(pool,context(req),id(p.branchId),p.measure,q));
  });
  app.get(path+'/my-time-targets',{preHandler:guard},async(req,reply)=>{
    const q=req.query as V;
    exact(q,['after','day','weeks'],[]);
    return reply.header('Cache-Control','private, no-store').send(await savedTargets(pool,context(req),id((req.params as V).branchId),q.after,q.day,q.weeks));
  });
  app.get(preference,{preHandler:guard},async(req,reply)=>{
    const p=req.params as V;
    exact(req.query as V,[]);
    return reply.header('Cache-Control','private, no-store').send(await personalTarget(pool,context(req),id(p.branchId),p.measure));
  });
  app.post(preference,{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,v=req.body as V;
    exact(req.query as V,[]);
    exact(v,['minutes','expectedRevision']);
    return reply.header('Cache-Control','private, no-store').send(await personalTarget(pool,context(req),id(p.branchId),p.measure,v));
  });
  app.get(path+'/:measure/time-target',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','week','offset','outcome'],['day','minutes']);
    return reply.header('Cache-Control','private, no-store').send(await timeTarget(pool,context(req),id(p.branchId),p.measure,q));
  });
  for(const suffix of ['/records','/records/:recordId']){
    app.get(path+'/:measure/time-target'+suffix,{preHandler:guard},async(req,reply)=>{
      const p=req.params as V,q=req.query as V;
      const allowed=['day','minutes','week','outcome','offset'];
      if(suffix==='/records')allowed.push('search');
      exact(q,allowed,['day','minutes','week','outcome']);
      return reply.header('Cache-Control','private, no-store').send(await weeklyRecordSummary(pool,context(req),id(p.branchId),p.measure,q,p.recordId===undefined?undefined:id(p.recordId)));
    });
  }
  app.get(path+'/:measure/time-target/records/:recordId/weeks',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes'],['day','minutes']);
    return reply.header('Cache-Control','private, no-store').send(await compareRecordWeeks(pool,context(req),id(p.branchId),p.measure,id(p.recordId),q.day,q.minutes));
  });
  app.get(path+'/:measure/time-target/record-movement',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','group','offset','totals','worksheetSha256','search'],['day','minutes','group']);
    return reply.header('Cache-Control','private, no-store').send(await recordMovement(pool,context(req),id(p.branchId),p.measure,q));
  });
  app.get(path+'/:measure/time-target/record-movement/worksheet.csv',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','minutes','sha256'],['day','minutes','sha256']);
    const file=await movementWorksheet(pool,context(req),id(p.branchId),p.measure,q.day,q.minutes,q.sha256);
    return reply.type('text/csv; charset=utf-8').header('Cache-Control','private, no-store')
      .header('Content-Disposition','attachment; filename="'+file.filename+'"').send(Buffer.from(file.bytes,'utf8'));
  });
  app.get(path+'/:measure/weeks',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day'],['day']);
    return reply.header('Cache-Control','private, no-store').send(await compareWeeks(pool,context(req),id(p.branchId),p.measure,q.day));
  });
  app.get(path,{preHandler:guard},async(req,reply)=>{
    exact(req.query as V,[]);
    return reply.header('Cache-Control','private, no-store').send(await catalog(pool,context(req),id((req.params as V).branchId)));
  });
  app.get(path+'/:measure/records/:recordId/stays/:revision',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','observed','offset'],['day','observed']);
    if(!/^[1-9]\d{0,9}$/.test(p.revision)||Number(p.revision)>2147483647)bad('Choose a valid source edition.');
    return reply.header('Cache-Control','private, no-store').send(await baseline(pool,context(req),id(p.branchId),p.measure,q,
      {recordId:id(p.recordId),revision:Number(p.revision)}));
  });
  app.get(path+'/:measure',{preHandler:guard},async(req,reply)=>{
    const p=req.params as V,q=req.query as V;
    exact(q,['day','observed','offset'],['day']);
    return reply.header('Cache-Control','private, no-store').send(await baseline(pool,context(req),id(p.branchId),p.measure,q));
  });
}
