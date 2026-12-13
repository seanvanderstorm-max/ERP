import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {ApiError} from '../../src/domain/errors.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';
import {warehouse,warehouseFrom} from './warehouse.js';
import {tenantAOtherEntity,tenantBWriter} from './principals.js';
import {withScope} from '../../src/db/scope.js';
import type {RequestContext} from '../../src/auth/context.js';
import type {V} from '../../src/group-reporting/model.js';
export const groupPath='/v1/group-reporting';
export const groupPin=(e:V)=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export const groupOpening={title:'Texas Roofing Group',periodStart:'2026-03-01',periodEnd:'2026-03-31',reason:'Wholly owned Texas roofing reporting group.'};
export async function groupReportingFixture(db?:Parameters<typeof warehouseFrom>[0]){
 const f=db?await warehouseFrom(db):await warehouse();
 const sourceMember=async(name:string,context=tenantAOtherEntity)=>{const branches=(await withScope(f.db.owner,context,c=>c.query('SELECT id FROM roof_ops.branch WHERE disabled_at IS NULL'))).rows.map(r=>r.id);
 const p=await provisionMembership(f.db.owner,{issuer:'https://synthetic.invalid',subject:'group-source-'+name,tenantId:context.tenantId,entityId:context.entityId,branchIds:branches,grants:[...operatingGrants],operator:'group-test',reason:'Isolated subsidiary reporting fixture'});
 return {...context,grants:[...operatingGrants],subject:p.id,branchIds:branches};};
 const source=await sourceMember('controller'),sourceReviewer=await sourceMember('reviewer');
 const users:Record<string,RequestContext>={admin:f.admin,reviewer:f.reviewer,counter:f.counter,other:await sourceMember('other-tenant',tenantBWriter),source,sourceReviewer};
 const app=createApp({pool:f.pool,authenticate:async token=>{const ctx=users[token??''];if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Sign in');return ctx;}});
 const get=(url:string,user='admin')=>app.inject({url,headers:{authorization:user}});
 const post=(action:string,data:V,head?:V|null,user='admin',key:string=randomUUID())=>app.inject({method:'POST',url:groupPath,headers:{authorization:user,'idempotency-key':key},payload:{action,data,...(head?{workbook:groupPin(head)}:{})}});
 const saveGroup=async(action:string,data:V,head?:V|null,user='admin')=>{const r=await post(action,data,head,user);assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
 return {...f,users,source,sourceReviewer,get,post,saveGroup,close:async()=>{await app.close();await f.close();}};}
