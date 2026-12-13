import {isAbsolute} from 'node:path';
import {realpath,stat} from 'node:fs/promises';
import type {FastifyInstance} from 'fastify';
import staticFiles from '@fastify/static';

export async function registerWeb(app:FastifyInstance,root:string){
  if(!isAbsolute(root))throw Error('ROOF_WEB_ROOT must be an explicit absolute build directory');
  const directory=await realpath(root);
  if(!(await stat(directory+'/index.html')).isFile()||!(await stat(directory+'/assets')).isDirectory())throw Error('Built web root required');
  app.register(async web=>{
    await web.register(staticFiles,{root:directory,serve:false,index:false,dotfiles:'deny'});
    for(const url of ['/','/workspace','/demo','/sign','/pilot-history-verifier'])web.get(url,async(_request,reply)=>reply.sendFile('index.html'));
    web.get('/roof-mark.svg',async(_request,reply)=>reply.sendFile('roof-mark.svg'));
    // Preserve only the documents already explicitly published by the root build.
    for(const filename of ['API-CONTRACTS.md','ARCHITECTURE.md','COMPETITOR-MATRIX.md','DOMAIN-MODEL.md','OPERATIONS.md','PRODUCT-SPECIFICATION.md','REA-INTEGRATION.md','README.md','migration-template.csv'])web.get('/docs/'+filename,async(_request,reply)=>reply.sendFile('docs/'+filename));
    web.get('/db/001_financial_foundation.sql',async(_request,reply)=>reply.sendFile('db/001_financial_foundation.sql'));
    web.get('/assets/:filename',{schema:{params:{type:'object',additionalProperties:false,required:['filename'],properties:{filename:{type:'string',pattern:'^[A-Za-z0-9][A-Za-z0-9_-]*\\.(m?js|css|woff2?|svg|png)$'}}}}},async(request,reply)=>reply.sendFile('assets/'+(request.params as {filename:string}).filename));
  });
}
