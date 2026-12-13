import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {provisionMembership} from '../scripts/provision-identity.js';
import {createApp} from '../src/http/app.js';
import {setupDatabase} from './helpers/database.js';
import {branchAId,branchA2Id,tenantAWriter} from './helpers/principals.js';

test('fresh first-job setup resumes saved relationships and retries each manual step once, then opens claim intake',async()=>{
  const db=await setupDatabase();
  const grants=[...tenantAWriter.grants,'claims:read','claims:write'];
  let app;
  try {
    const member=await provisionMembership(db.owner,{issuer:'https://first-job.example.test',subject:'coordinator',
      tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,branchIds:[branchAId],grants,operator:'fixture',reason:'Test manual first-job setup'});
    const ctx={...tenantAWriter,subject:member.id,grants};
    const api=createApp({pool:db.pool,authenticate:async()=>ctx});
    app=api;
    const headers={authorization:'Bearer fixture'};
    const get=(url:string)=>api.inject({url,headers});
    const post=(url:string,payload:object,key?:string)=>api.inject({
      method:'POST',url,payload,headers:{...headers,...(key?{'idempotency-key':key}:{})}
    });
    const kinds=['customers','properties','jobs'] as const;
    type Kind=typeof kinds[number];
    const recordPath=(kind:Kind)=>'/v1/operating-records/'+kind;
    const catalog=async()=>{
      const snapshots=await Promise.all(kinds.map(async kind=>{
        const page=await get('/v1/workspace-catalog/'+kind+'?limit=500');
        assert.equal(page.statusCode,200,page.body);
        assert.equal(page.json().nextCursor,null);
        return [kind,page.json()] as const;
      }));
      const check=await post('/v1/workspace-catalog/check',{kinds});
      assert.equal(check.statusCode,200,check.body);
      for(const [kind,page] of snapshots)assert.equal(check.json().fingerprints[kind],page.catalogFingerprint);
      return Object.fromEntries(snapshots) as Record<Kind,{records:{id:string;customerId?:string;propertyId?:string}[]}>;
    };
    const fresh=await catalog();
    for(const kind of kinds)assert.deepEqual(fresh[kind].records,[]);

    // Retry with the same key after the first response is lost, as the workspace create form does.
    const save=async(kind:Kind,payload:object)=>{
      const key=randomUUID();
      const created=await post(recordPath(kind),payload,key);
      assert.equal(created.statusCode,201,created.body);
      const replay=await post(recordPath(kind),payload,key);
      assert.equal(replay.statusCode,200,replay.body);
      assert.deepEqual(replay.json(),created.json());
      return created.json().record;
    };
    const customer=await save('customers',{displayName:'First roof owner'});
    const afterCustomer=await catalog();
    assert.deepEqual(afterCustomer.customers.records.map(c=>c.id),[customer.id]);
    assert.deepEqual(afterCustomer.properties.records,[]);
    const selectedCustomer=afterCustomer.customers.records[0]!;
    const property=await save('properties',{customerId:selectedCustomer.id,addressLine1:'1201 Fixture Road',city:'Fort Worth',stateCode:'TX',postalCode:'76102'});
    const afterProperty=await catalog();
    const choices=afterProperty.properties.records.filter(item=>item.customerId===selectedCustomer.id);
    assert.deepEqual(choices.map(p=>p.id),[property.id]);
    assert.deepEqual(afterProperty.jobs.records,[]);
    const input={customerId:selectedCustomer.id,propertyId:choices[0]!.id,branchId:branchAId,
      name:'First roof replacement',number:'TX-FIRST-01',state:'draft'};
    const wrongBranch=await post(recordPath('jobs'),{...input,branchId:branchA2Id},randomUUID());
    assert.equal(wrongBranch.statusCode,403,wrongBranch.body);
    const job=await save('jobs',input);
    const opened=await get(recordPath('jobs')+'/'+job.id);
    assert.equal(opened.statusCode,200,opened.body);
    assert.deepEqual(opened.json(),job);
    for(const [key,value] of Object.entries(input))assert.equal(job[key],value,key);
    const finished=await catalog();
    for(const [kind,record] of [['customers',customer],['properties',property],['jobs',job]] as const){
      assert.deepEqual(finished[kind].records.map(r=>r.id),[record.id]);
    }

    const otherCustomer=await save('customers',{displayName:'Different owner'});
    const wrongProperty=await post(recordPath('jobs'),{...input,number:'TX-WRONG-OWNER',customerId:otherCustomer.id},randomUUID());
    assert.equal(wrongProperty.statusCode,422,wrongProperty.body);
    assert.deepEqual((await catalog()).jobs.records.map(r=>r.id),[job.id]);
    const intakePath='/v1/claims?jobId='+job.id;
    const intake=await get(intakePath);
    assert.equal(intake.statusCode,200,intake.body);
    assert.deepEqual(intake.json().records,[]);
    const claim=await post('/v1/claims',{jobId:job.id,jobRevision:job.revision,data:{carrier:'Fixture carrier',claimReference:'FIRST-CLAIM',
      lossDate:new Date().toISOString().slice(0,10),adjusterName:'',adjusterContact:'',status:'reported',notes:''}},randomUUID());
    assert.equal(claim.statusCode,201,claim.body);
    const retained=claim.json().record;
    assert.deepEqual([retained.jobId,retained.source.customerId,retained.source.propertyId,retained.branchId],
      [job.id,customer.id,property.id,branchAId]);
    const claims=await get(intakePath);
    assert.deepEqual(claims.json().records.map((r:{id:string})=>r.id),[retained.id]);
  } finally {await app?.close();await db.close();}
});
