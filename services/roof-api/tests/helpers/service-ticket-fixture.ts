import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionMembership} from '../../scripts/provision-identity.js';
import {withScope} from '../../src/db/scope.js';
import {createApp} from '../../src/http/app.js';
import type {RequestContext} from '../../src/auth/context.js';
import {branchAId,branchA2Id,tenantAWriter,tenantBWriter} from './principals.js';
import {setupDatabase} from './database.js';

export type TicketValues=Record<string,string|number|boolean|null>;
export const openingValues={subject:'Leak at the rear dormer',reportedOn:'2024-01-01',reportedBy:'Site manager',
  description:'Water came through the rear dormer during rain.',priority:'urgent',followUpOn:'2024-01-19'};

export async function serviceTicketFixture(issuer='https://service-desk.example.test'){
  const db=await setupDatabase();
  try{
    const member=async(subject:string,base:RequestContext,branchIds:readonly string[],grants:readonly string[])=>{
      const account=await provisionMembership(db.owner,{issuer,subject,tenantId:base.tenantId,entityId:base.entityId,branchIds:[...branchIds],grants:[...grants],
        operator:'service-ticket-fixture',reason:'Verify service ticket workflow'});
      return {...base,subject:account.id,branchIds,grants};
    };
    const writer=await member('dispatcher',tenantAWriter,[branchAId],tenantAWriter.grants);
    const reader=await member('observer',tenantAWriter,[branchAId],['scope:read','customers:read','properties:read','jobs:read']);
    const offsite=await member('offsite',tenantAWriter,[branchA2Id],tenantAWriter.grants);
    const otherCompany=await member('other-company',tenantBWriter,tenantBWriter.branchIds,tenantBWriter.grants);
    const actors:Record<string,RequestContext>={writer,reader,offsite,otherCompany};
    const app=createApp({pool:db.pool,authenticate:async token=>actors[token??'writer']??reader});
    const create=async(kind:string,payload:object)=>{
      const res=await app.inject({method:'POST',url:'/v1/operating-records/'+kind,headers:{authorization:'writer','idempotency-key':randomUUID()},payload});
      assert.equal(res.statusCode,201,res.body);
      return res.json().record;
    };
    const customer=await create('customers',{displayName:'Fixture roofing service customer'});
    const property=await create('properties',{customerId:customer.id,addressLine1:'55 Service Way',city:'Fort Worth',stateCode:'TX',postalCode:'76102'});
    const job=await create('jobs',{customerId:customer.id,propertyId:property.id,branchId:branchAId,name:'Service roof',number:'SVC-1'});
    const path='/v1/jobs/'+job.id+'/service-tickets';
    const get=(suffix='',actor='writer')=>app.inject({url:path+suffix,headers:{authorization:actor}});
    const post=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>app.inject({method:'POST',url:path+suffix,
      headers:{authorization:actor,'idempotency-key':key},payload});
    const open=async(values:TicketValues=openingValues)=>{
      const res=await post('',{jobRevision:job.revision,values});
      assert.equal(res.statusCode,201,res.body);return res.json().ticket;
    };
    const effects=()=>withScope(db.pool,writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.contract) contracts,
      (SELECT count(*) FROM roof_ops.billing_record) bills,
      (SELECT count(*) FROM roof_ops.cash_record) cash,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash_journals,
      (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar_journals`)).rows[0]);
    return {db,app,customer,property,job,writer,reader,offsite,otherCompany,path,get,post,open,effects,
      close:async()=>{await app.close();await db.close();}};
  }catch(e){await db.close();throw e;}
}
