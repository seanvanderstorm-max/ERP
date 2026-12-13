import type {FastifyInstance,FastifyRequest} from 'fastify';
import type {Pool} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {exact} from '../estimates/calculation.js';
import {bad,id,sha,type V} from './amendment-base.js';
import {queueAccess,queueFilter,queueRows} from './amendment-authority-queue.js';
import {captureQueue,discardQueue,exportQueue,queueAttachment} from './amendment-queue-export.js';

export function registerAuthorityQueue(app:FastifyInstance,pool:Pool,guard:(r:FastifyRequest)=>Promise<void>,context:(r:FastifyRequest)=>RequestContext){
  const path='/v1/customer-authority-queue',opts={preHandler:guard},keys=['branchId','status','search'];
  app.get(path,opts,async(request,reply)=>{
    const q=request.query as V;exact(q,[...keys,'limit','afterId'],['branchId']);
    if(q.limit!==undefined&&(typeof q.limit!=='string'||!/^[1-9]\d{0,2}$/.test(q.limit)||Number(q.limit)>100))return bad('Choose a page size from 1 to 100.');
    const filter=queueFilter(q),ctx=context(request),after=q.afterId===undefined?null:id(q.afterId),limit=Number(q.limit??25);
    const result=await withScope(pool,ctx,async c=>{
      const now=await queueAccess(c,ctx,filter.branchId,false),rows=await queueRows(c,filter,after,limit+1),items=rows.slice(0,limit);
      return {...filter,items,nextAfterId:rows.length>limit?items.at(-1)!.amendmentId:null,canExport:now.grants.includes('contracts:export')};
    },true);return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.get(path+'/export-preview',opts,async(request,reply)=>{
    const q=request.query as V;exact(q,keys,['branchId']);const filter=queueFilter(q),ctx=context(request);
    const result=await withScope(pool,ctx,async c=>{await queueAccess(c,ctx,filter.branchId,true);return captureQueue(c,filter);},true);
    return reply.header('Cache-Control','private, no-store').send(result);
  });
  app.post(path+'/export',opts,async(request,reply)=>{
    exact(request.query as V,[]);const body=request.body as V;exact(body,[...keys,'expectedSha256'],['branchId','expectedSha256']);
    const filter=queueFilter(body),ctx=context(request);if(!sha(body.expectedSha256))return bad('Use the checksum from the current export preview.');
    const abort=new AbortController(),disconnect=()=>{if(!reply.raw.writableFinished)abort.abort();};
    reply.raw.once('close',disconnect);
    let file:Awaited<ReturnType<typeof exportQueue>>|undefined;
    try{for(let attempt=1;;attempt++){
      try{
        await withScope(pool,ctx,async c=>{const now=await queueAccess(c,ctx,filter.branchId,true,true);file=await exportQueue(c,now,filter,body.expectedSha256,abort.signal);},'repeatable-read');break;
      }catch(error){
        if(file){await discardQueue(file);file=undefined;}
        if(attempt>=3||!['40001','40P01'].includes((error as {code:string}).code))throw error;
      }
    }}finally{reply.raw.off('close',disconnect);}
    const out=file!;
    if(reply.raw.destroyed){await discardQueue(out);return;}
    return reply.type('application/json; charset=utf-8').header('Cache-Control','private, no-store').header('X-Content-Type-Options','nosniff')
      .header('Content-Disposition','attachment; filename="customer-authority-'+filter.branchId+'.json"').header('Content-Length',out.bytes)
      .header('X-Snapshot-Sha256',out.snapshot).header('X-Content-Sha256',out.sha).header('X-Export-Id',out.exportId).send(queueAttachment(out));
  });
}
