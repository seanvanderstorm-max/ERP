import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {warehouse,warehouseFrom} from './warehouse.js';
import type {V} from '../../src/cash-forecasts/model.js';
export const cashPath='/v1/cash-forecasts';
export const openingData={title:'Texas operating cash',startOn:'2026-01-05',observedOn:'2026-01-04',openingCents:'0',accountReference:'Operating cash',evidenceKind:'new_company_zero',evidence:null,reason:'I observed the opening cash of the new company at zero.'};
export const cashPin=(e:V)=>({id:e.planId,revision:e.revision,sha256:e.sha256});
export async function cashFixture(db?:Parameters<typeof warehouseFrom>[0]){
  const f=db?await warehouseFrom(db):await warehouse();
  const submit=(action:string,data:V,plan:V|null=null,user='admin',key:string=randomUUID())=>f.post(cashPath,{action,data,...(plan?{plan:cashPin(plan)}:{})},user,key);
  const save=async(action:string,data:V,plan:V|null=null,user='admin')=>{const r=await submit(action,data,plan,user);assert.equal(r.statusCode,201,r.body);return r.json().event as V;};
  const active=async()=>{const draft=await save('propose_opening',openingData);return save('approve_opening',{reason:'Verified the signed new-company declaration.'},draft,'reviewer');};
  return {...f,submit,saveCash:save,active};
}
