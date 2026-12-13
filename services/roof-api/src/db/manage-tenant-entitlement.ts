import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../config.js';
import {prepareTenantFeatureEntitlement,reviewTenantFeatureEntitlement} from '../tenant-entitlements/control.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let pool:Pool|undefined;
  try{
    if(process.argv.length!==3)throw new Error('Explicit signed entitlement request JSON path required');
    pool=new Pool({connectionString:databaseEnvironment().migrationUrl});
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'})) as Record<string,unknown>;
    if(request.action==='prepare-entitlement')console.log(JSON.stringify(await prepareTenantFeatureEntitlement(pool,request)));
    else if(request.action==='review-entitlement')console.log(JSON.stringify(await reviewTenantFeatureEntitlement(pool,request)));
    else throw new Error('Unsupported control request');
  }catch{console.error('Tenant entitlement change refused. Check the signed request, active operator key and independent review.');process.exitCode=1;}
  finally{await pool?.end();}
}
