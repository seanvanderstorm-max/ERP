import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../config.js';
import {transitionTenantLifecycle,type TenantLifecycleInput} from './tenant-lifecycle.js';
import {withVerifiedControlOperator} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let pool:Pool|undefined;
  try{
    if(process.argv.length!==3)throw new Error('Explicit lifecycle request JSON path required');
    pool=new Pool({connectionString:databaseEnvironment().migrationUrl});
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'})) as Record<string,unknown>;
    if(Object.keys(request).sort().join(',')!==['action','operatorId','reason','signature','tenantId'].sort().join(','))
      throw new Error('Unexpected lifecycle request fields');
    const result=await withVerifiedControlOperator(pool,request,(operator,operatorIdentityMemberId)=>{
      const input={tenantId:request.tenantId,action:request.action,operator,operatorIdentityMemberId,reason:request.reason} as TenantLifecycleInput;
      return transitionTenantLifecycle(pool!,input);
    });
    console.log(JSON.stringify(result));
  }catch{console.error('Tenant lifecycle change refused. Check the explicit request, active state and operator database access.');process.exitCode=1;}
  finally{await pool?.end();}
}
