import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createApp} from '../../src/http/app.js';
import {ApiError} from '../../src/domain/errors.js';
import {groupReportingFixture} from './group-reporting-fixture.js';
import type {V} from '../../src/operating-budgets/model.js';
export const budgetPath='/v1/operating-budgets';
export const budgetPin=(e:V)=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export async function budgetFixture(){
  const f=await groupReportingFixture();
  const app=createApp({pool:f.pool,authenticate:async token=>{const ctx=f.users[token??''];if(!ctx)throw new ApiError('UNAUTHENTICATED',401,'Sign in');return ctx;}});
  const postBudget=(action:string,data:V,head?:V|null,user='admin',key:string=randomUUID())=>app.inject({method:'POST',url:budgetPath,headers:{authorization:user,'idempotency-key':key},payload:{action,data,...(head?{workbook:budgetPin(head)}:{})}});
  const saveBudget=async(action:string,data:V,head?:V|null,user='admin')=>{const r=await postBudget(action,data,head,user);assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
  return {...f,postBudget,saveBudget,close:async()=>{await app.close();await f.close();}};
}
