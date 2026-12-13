import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../config.js';
import {recordTenantActivationReadiness} from './tenant-activation-readiness.js';
import {withVerifiedControlOperator} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let pool:Pool|undefined;
  try{
    if(process.argv.length!==3)throw new Error('Explicit activation readiness request JSON path required');
    pool=new Pool({connectionString:databaseEnvironment().migrationUrl});
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    if(!request||typeof request!=='object'||Array.isArray(request))throw new Error('Object request required');
    const expected=request.action==='prepare'?['action','checklist','operatorId','reason','signature','tenantId']:
      request.action==='approve'?['action','operatorId','reason','reviewId','signature','tenantId']:[];
    if(Object.keys(request).sort().join(',')!==expected.sort().join(','))throw new Error('Unexpected readiness request fields');
    const result=await withVerifiedControlOperator(pool,request,(operator,operatorIdentityMemberId)=>{
      const {operatorId:_operatorId,signature:_signature,...input}=request;
      input.operator=operator;
      input.operatorIdentityMemberId=operatorIdentityMemberId;
      return recordTenantActivationReadiness(pool!,input);
    });
    console.log(JSON.stringify(result));
  }catch{console.error('Tenant activation readiness action refused. Check the explicit request, current checklist and independent operator access.');process.exitCode=1;}
  finally{await pool?.end();}
}
