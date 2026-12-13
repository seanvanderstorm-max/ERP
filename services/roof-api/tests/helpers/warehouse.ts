import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {withScope} from '../../src/db/scope.js';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import type {RequestContext} from '../../src/auth/context.js';
import type {V} from '../../src/claims/amendment-base.js';
import {ApiError} from '../../src/domain/errors.js';
import {createApp} from '../../src/http/app.js';
import {setupDatabase} from './database.js';
import {branchAId,branchBId,tenantAWriter,tenantBWriter} from './principals.js';
export const ops='/v1/branches/'+branchAId+'/inventory-operations',counts='/v1/branches/'+branchAId+'/stock-counts';
export async function warehouse(){
  const db=await setupDatabase();
  return warehouseFrom(db,true);
}
export async function warehouseFrom(db:Awaited<ReturnType<typeof setupDatabase>>,ownsDatabase=false){
  const pool=new Pool({connectionString:process.env.DATABASE_URL,max:5});
  const fullBranches=(await withScope(db.owner,tenantAWriter,c=>c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL ORDER BY id'))).rows.map(b=>String(b.id));
  const member=async(name:string,ctx:RequestContext,branchId:string,grants:string[])=>{
    const branches=name==='supervisor'||name==='reviewer'?fullBranches:[branchId];
    const m=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'inventory-'+name,tenantId:ctx.tenantId,entityId:ctx.entityId,
      branchIds:branches,grants,operator:'warehouse-test',reason:'Synthetic warehouse operations'});
    return {...ctx,subject:m.id,branchIds:branches,grants};
  };
  const admin=await member('supervisor',tenantAWriter,branchAId,[...operatingGrants]),reviewer=await member('reviewer',tenantAWriter,branchAId,[...operatingGrants]);
  const counter=await member('counter',tenantAWriter,branchAId,['scope:read']),counter2=await member('counter-two',tenantAWriter,branchAId,['scope:read']);
  const other=await member('other-branch',tenantBWriter,branchBId,[...operatingGrants]),users:Record<string,RequestContext>={admin,reviewer,counter,counter2,other};
  const app=createApp({pool,authenticate:async token=>{const ctx=users[token??''];if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Sign in');return ctx;}});
  const get=(url:string,user='admin')=>app.inject({url,headers:{authorization:user}});
  const post=(url:string,payload:V,user='admin',key:string=randomUUID())=>app.inject({method:'POST',url,headers:{authorization:user,'idempotency-key':key},payload});
  const command=(action:string,data:V,user='admin',key:string=randomUUID())=>post(ops,{action,data},user,key);
  const save=async(action:string,data:V,user='admin')=>{const r=await command(action,data,user);assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
  const seedStock=async(code='RIDGE-12',values:V={})=>{
    const data={itemCode:code,itemName:'Ridge cap',unit:'bundle',location:'Fort Worth yard',bin:'B4',countDate:'2026-01-02',
      sourceReference:'SHEET-1',ownershipBasis:'Company tags and consignor count sheet.',usable:'12',damaged:'2',quarantined:'0',thirdParty:'5',...values};
    const r=await post(counts,{action:'record_count',expectedRevision:0,expectedSha256:null,data,reason:null});
    assert.equal(r.statusCode,201,r.body);const e=r.json().event;
    const accepted=await post(counts+'/'+e.stockId,{action:'review_count',expectedRevision:e.revision,expectedSha256:e.sha256,decision:'accept',reason:'Compared original count sheet.'},'reviewer');
    assert.equal(accepted.statusCode,201,accepted.body);return accepted.json().event as V;
  };
  const recount=async(e:V,who:'counter'|'counter2',usable:string)=>{
    const task=await save('assign_blind_recount',{stockId:e.stockId,sourceRevision:e.revision,sourceSha256:e.sha256,assigneeId:users[who]!.subject,dueDate:'2026-01-08'});
    const r=await post(ops+'/mine/'+task.recordId,{countDate:'2026-01-07',sourceReference:'Count '+who,usable,damaged:'0',quarantined:'0',thirdParty:'0'},who);
    assert.equal(r.statusCode,201,r.body);return (await get(ops+'/'+task.recordId)).json().latest;
  };
  return {db,pool,admin,reviewer,counter,counter2,other,get,post,command,save,seedStock,recount,close:async()=>{await app.close();await pool.end();if(ownsDatabase)await db.close();}};
}
