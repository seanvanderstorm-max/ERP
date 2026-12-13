import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {checkRegister} from '../src/commercial/retainage-reconciliation.js';
import {withScope} from '../src/db/scope.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {operatingGrants,provisionMembership} from '../scripts/provision-identity.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {setupDatabase} from './helpers/database.js';

test('controller export uses the contract job and requires current financial export access',async()=>{
  const db=await setupDatabase();
  let app:ReturnType<typeof createApp>|undefined;
  try {
    const f=await billingFixture(db);
    const contract=await withScope(db.pool,f.writer,async c=>(await c.query(
      'SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0].id);
    const grants=[...new Set([...operatingGrants,'commercial-schedules:read'])];
    const member=await provisionMembership(db.owner,{issuer:'https://reconciliation.example.test',
      subject:'controller',tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],
      grants,operator:'fixture',reason:'Review synthetic retainage'});
    let acting={...f.writer,subject:member.id,grants};
    app=createApp({pool:db.pool,authenticate:async()=>acting});
    const asOf=new Date().toISOString().slice(0,10);
    const url='/v1/contracts/'+contract+'/retainage-reconciliation?asOf='+asOf;
    const response=await app.inject({url});
    assert.equal(response.statusCode,200,response.body);
    const {sha256,...pack}=response.json();
    assert.equal(sha256,proposalHash(pack));
    assert.deepEqual([pack.jobId,pack.contractId,pack.customer.totalHeldCents,pack.subcontractor.totalHeldCents],
      [f.job.id,contract,'0','0']);
    assert.match(String(response.headers['cache-control']),/no-store/);
    assert.equal((await app.inject({url:url+'&jobId='+f.job.id})).statusCode,400);
    acting={...acting,grants:grants.filter(g=>g!=='disbursements:export')};
    assert.equal((await app.inject({url})).statusCode,403);
  } finally {await app?.close();await db.close();}
});

test('a report with missing lots or a different job cannot be exported',()=>{
  const b={heldCents:'150'},position={jobId:'same',...b,items:[{remainingCents:'150'}],buckets:[b]};
  const report={totalHeldCents:'150',buckets:[b],positions:[position]};
  checkRegister(report,'same');
  assert.throws(()=>checkRegister(report,'other'));
  assert.throws(()=>checkRegister({...report,positions:[{...position,items:[]}]},'same'));
});
