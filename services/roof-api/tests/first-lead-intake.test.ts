import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {provisionMembership} from '../scripts/provision-identity.js';
import {createApp} from '../src/http/app.js';
import {countScopedRows,setupDatabase} from './helpers/database.js';
import {branchAId,tenantAWriter} from './helpers/principals.js';

test('a fresh sales desk captures the first customer, property and inquiry with no job-creation grant or job',async()=>{
  const db=await setupDatabase();
  let app;
  try{
    const grants=['scope:read','customers:read','customers:create','properties:read','properties:create','jobs:read','leads:read','leads:create'];
    const member=await provisionMembership(db.owner,{issuer:'https://first-inquiry.example.test',subject:'intake',tenantId:tenantAWriter.tenantId,
      entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'fixture',reason:'First inquiry from a clean company'});
    const ctx={...tenantAWriter,subject:member.id,grants};
    const api=createApp({pool:db.pool,authenticate:async()=>ctx});
    app=api;
    const headers={authorization:'Bearer fixture'};
    const lookup=(url:string)=>api.inject({url,headers});
    const create=(url:string,payload:object,key=randomUUID())=>api.inject({method:'POST',url,payload,headers:{...headers,'idempotency-key':key}});
    for(const table of ['customer','property','job'] as const)assert.equal(await countScopedRows(db.pool,table,ctx),0);
    const leads=await lookup('/v1/crm/leads');
    assert.equal(leads.statusCode,200,leads.body);assert.deepEqual(leads.json().records,[]);
    const capture=async(url:string,payload:object)=>{
      const key=randomUUID(),saved=await create(url,payload,key);
      assert.equal(saved.statusCode,201,saved.body);
      const replay=await create(url,payload,key);
      assert.equal(replay.statusCode,200,replay.body);assert.deepEqual(replay.json(),saved.json());
      return saved.json().record;
    };
    const records='/v1/operating-records/';
    const customer=await capture(records+'customers',{displayName:'New roof owner'});
    const property=await capture(records+'properties',{customerId:customer.id,addressLine1:'18 Inquiry Way',city:'Austin',stateCode:'TX',postalCode:'78701'});
    const duplicates=await lookup('/v1/crm/leads/duplicates?'+new URLSearchParams({branchId:branchAId,customerId:customer.id,propertyId:property.id}));
    assert.equal(duplicates.statusCode,200,duplicates.body);assert.deepEqual(duplicates.json().records,[]);
    const payload={title:'Leak by skylight',source:'Phone',ownerId:member.id,branchId:branchAId,customerId:customer.id,propertyId:property.id,nextAction:'Arrange inspection'};
    const lead=await capture('/v1/crm/leads',payload);
    for(const [key,value] of Object.entries(payload))assert.equal(lead[key],value);
    assert.equal(lead.stageCode,'new');
    const duplicate=await create('/v1/crm/leads',payload);
    assert.equal(duplicate.json().error,'DUPLICATE_REVIEW_REQUIRED');
    assert.deepEqual((await lookup('/v1/crm/leads')).json().records.map((r:{id:string})=>r.id),[lead.id]);
    assert.equal(await countScopedRows(db.pool,'customer',ctx),1);assert.equal(await countScopedRows(db.pool,'property',ctx),1);
    assert.equal(await countScopedRows(db.pool,'job',ctx),0);
  }finally{await app?.close();await db.close();}
});
