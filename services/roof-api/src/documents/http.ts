import type {Pool} from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import {requireGrant,uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {listQuery} from '../http/schemas.js';
import {evidenceRecoveryBasis} from './recovery-basis.js';
import {documentReviewUsage} from './review-usage.js';
import {scannerAvailability,uploadDocument,rescanDocument,listDocuments,listVersions,downloadDocument,retireDocument,MAX_DOCUMENT_BYTES,type DocumentOptions} from './service.js';

export function registerDocuments(app:FastifyInstance,pool:Pool,guard:(request:FastifyRequest)=>Promise<void>,context:(request:FastifyRequest)=>RequestContext,options:DocumentOptions){
  app.get('/v1/documents/recovery-basis',{preHandler:guard},async(req,reply)=>reply.header('Cache-Control','private, no-store').send(await evidenceRecoveryBasis(pool,context(req))));
  app.get('/v1/documents/scanning-availability',{preHandler:guard},async(req,reply)=>{requireGrant(context(req),'documents:read');return reply.header('Cache-Control','private, no-store').send({status:await scannerAvailability(options)});});
  for(const inspection of [false,true])app.register(async files=>{
    // Authentication and cookie CSRF run before the binary request body is buffered.
    files.addHook('onRequest',async request=>{await guard(request);const ctx=context(request),read=['GET','HEAD'].includes(request.method);requireGrant(ctx,read?'documents:read':request.method==='DELETE'?'documents:delete':'documents:upload');if(inspection){requireGrant(ctx,'inspections:read');if(!read)requireGrant(ctx,'inspections:update');}});
    files.addContentTypeParser('application/octet-stream',{parseAs:'buffer',bodyLimit:MAX_DOCUMENT_BYTES},(_request,body,done)=>done(null,body));
    const id={type:'string',pattern:uuidPattern.source};
    const params=(names:string[])=>({type:'object',additionalProperties:false,required:names,properties:Object.fromEntries(names.map(n=>[n,id]))});
    type Params={ownerId:string;documentId:string;versionId:string};
    const revision=(request:FastifyRequest)=>{
      const value=request.headers['if-match'];const match=typeof value==='string'?/^(?:"([1-9]\d*)"|([1-9]\d*))$/.exec(value):null;
      const n=match?Number(match[1]??match[2]):NaN;if(!Number.isSafeInteger(n))throw new ApiError('INVALID_REQUEST',400,'Positive If-Match revision required');return n;
    };
    const query=(request:FastifyRequest)=>{const q=request.query as {limit?:string;afterId?:string};return {limit:q.limit===undefined?undefined:Number(q.limit),afterId:q.afterId};};
    const base=inspection?'/v1/inspections/:ownerId/documents':'/v1/jobs/:ownerId/documents';
    const owner=(id:string)=>inspection?{inspectionId:id}:id;
    if(!inspection)files.get(base+'/:documentId/versions/:versionId/review-usage',{schema:{params:params(['ownerId','documentId','versionId']),querystring:listQuery}},request=>{const p=request.params as Params;return documentReviewUsage(pool,context(request),p.ownerId,p.documentId,p.versionId,request.query as Record<string,any>);});
    files.get(base,{schema:{params:params(['ownerId']),querystring:listQuery}},request=>listDocuments(pool,context(request),owner((request.params as Params).ownerId),query(request)));
    for(const append of [false,true]){
      files.post(append?base+'/:documentId/versions':base,{bodyLimit:MAX_DOCUMENT_BYTES,schema:{params:params(append?['ownerId','documentId']:['ownerId']),querystring:{type:'object',additionalProperties:false}}},async(request,reply)=>{
        if(!Buffer.isBuffer(request.body)||request.headers['content-type']!=='application/octet-stream')throw new ApiError('UNSUPPORTED_MEDIA_TYPE',415,'Use application/octet-stream');
        const key=request.headers['idempotency-key'],filename=request.headers['x-document-name'],mediaType=request.headers['x-document-type'];
        if(typeof key!=='string'||typeof filename!=='string'||typeof mediaType!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key, X-Document-Name and X-Document-Type required');
        const {ownerId,documentId}=request.params as Params;
        const outcome=await uploadDocument(pool,context(request),{...(inspection?{inspectionId:ownerId}:{jobId:ownerId}),key,filename,mediaType,bytes:request.body,...(append?{documentId,expectedRevision:revision(request)}:{})},options);
        return reply.code(outcome.replayed?200:201).send(outcome.result);
      });
    }
    files.get(base+'/:documentId/versions',{schema:{params:params(['ownerId','documentId']),querystring:listQuery}},request=>{const p=request.params as Params;return listVersions(pool,context(request),owner(p.ownerId),p.documentId,query(request));});
    files.post(base+'/:documentId/versions/:versionId/rescan',{schema:{params:params(['ownerId','documentId','versionId']),querystring:{type:'object',additionalProperties:false},body:{type:'object',additionalProperties:false,maxProperties:0}}},async(request,reply)=>{
      const p=request.params as Params,key=request.headers['idempotency-key'];
      if(typeof key!=='string')throw new ApiError('INVALID_REQUEST',400,'Idempotency-Key required');
      const outcome=await rescanDocument(pool,context(request),owner(p.ownerId),p.documentId,p.versionId,revision(request),key,options);
      return reply.code(outcome.replayed?200:201).send(outcome.result);
    });
    files.get(base+'/:documentId/versions/:versionId/content',{schema:{params:params(['ownerId','documentId','versionId']),querystring:{type:'object',additionalProperties:false}}},async(request,reply)=>{
      const p=request.params as Params,result=await downloadDocument(pool,context(request),owner(p.ownerId),p.documentId,p.versionId,options);
      return reply.type('application/octet-stream').header('content-disposition',`attachment; filename="${result.version.filename}"`).header('content-security-policy',"sandbox; default-src 'none'").header('content-length',result.bytes.length).send(result.bytes);
    });
    files.delete(base+'/:documentId',{schema:{params:params(['ownerId','documentId']),querystring:{type:'object',additionalProperties:false}}},async(request,reply)=>{
      const p=request.params as Params;await retireDocument(pool,context(request),owner(p.ownerId),p.documentId,revision(request));return reply.code(204).send();
    });
  });
}

