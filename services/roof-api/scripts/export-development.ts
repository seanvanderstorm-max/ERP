import {createHash} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool,type PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../src/auth/context.js';
import {ApiError} from '../src/domain/errors.js';
import {withScope} from '../src/db/scope.js';
import {databaseEnvironment} from '../src/config.js';
export type ExportManifest={format:string;scope:{tenantId:string;entityId:string};counts:Record<string,number>;sha256:string;data:Record<string,unknown[]>};
export async function exportDevelopment(pool:Pool,context:RequestContext):Promise<ExportManifest>{
  return withScope(pool,context,c=>exportScopedRecords(c,context),true);
}
// Also used inside the snapshot held open for pg_dump. No second snapshot is inferred.
export async function exportScopedRecords(c:PoolClient,context:RequestContext):Promise<ExportManifest>{
  requireGrant(context,'records:export');
    const branches=(await c.query('SELECT id FROM roof_ops.branch ORDER BY id')).rows;
    if(branches.some(b=>!context.branchIds.includes(b.id)))throw new ApiError('FORBIDDEN',403,'Export requires all entity branches');
    const data:Record<string,unknown[]>={},counts:Record<string,number>={};
    for(const table of ['tenant','legal_entity','branch','customer','property','job','command_receipt','audit_event']){
      const order=table==='command_receipt'?'subject,kind,key':'id';
      const rows=(await c.query(`SELECT * FROM roof_ops.${table} ORDER BY ${order}`)).rows;
      data[table]=rows;counts[table]=rows.length;
    }
    const scope={tenantId:context.tenantId,entityId:context.entityId};
    const sha256=createHash('sha256').update(JSON.stringify({scope,data})).digest('hex');
    return {format:'roof_ops_synthetic_v1',scope,counts,sha256,data};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const cfg=databaseEnvironment();if(!cfg.testDatabase)throw Error('Synthetic development database required');
  const pool=new Pool({connectionString:cfg.databaseUrl});
  try{
    const context={subject:'development-export',tenantId:'10000000-0000-4000-8000-000000000001',entityId:'10000000-0000-4000-8000-000000000002',branchIds:['10000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000004'],grants:['records:export'],requestId:'development-export'};
    const manifest=await exportDevelopment(pool,context);
    await writeFile(resolve('.local/development-export.json'),JSON.stringify(manifest,null,2));
    console.log(JSON.stringify({counts:manifest.counts,sha256:manifest.sha256}));
  }finally{await pool.end();}
}
