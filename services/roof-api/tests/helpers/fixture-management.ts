import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {ApiError} from '../../src/domain/errors.js';
import {groupReportingFixture} from './group-reporting-fixture.js';
import type {V} from '../../src/management-statements/model.js';
export const managementPath='/v1/management-statements';
export const managementPin=(e:V)=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export async function managementFixture(){
  const f=await groupReportingFixture();
  const app=createApp({pool:f.pool,authenticate:async token=>{const ctx=f.users[token??''];if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Sign in');return ctx;}});
  const postManagement=(action:string,data:V,head?:V|null,user='admin',key:string=randomUUID())=>app.inject({method:'POST',url:managementPath,headers:{authorization:user,'idempotency-key':key},payload:{action,data,...(head?{workbook:managementPin(head)}:{})}});
  const saveManagement=async(action:string,data:V,head?:V|null,user='admin')=>{const r=await postManagement(action,data,head,user);assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
  return {...f,postManagement,saveManagement,close:async()=>{await app.close();await f.close();}};
}
