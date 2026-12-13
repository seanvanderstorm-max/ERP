import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {calendarDay} from '../src/supplements/package-submissions.js';
import {setupDatabase} from './helpers/database.js';
import {disbursementFixture} from './helpers/disbursement-fixture.js';

process.env.ROOF_SHADOW_POSTING='synthetic_only';
test('subcontract payable approvals and partial releases preserve the same gross cost and retained proof',async t=>{
  const day=calendarDay(new Date().toISOString(),'America/Chicago');
  t.mock.timers.enable({apis:['Date'],now:new Date(day+'T18:00:00Z')});
  const db=await setupDatabase();let app:ReturnType<typeof createApp>|undefined;
  try{
    const f=await disbursementFixture(db,true,{rateBps:1100,agreementReference:'SUB-WIP-221'});
    let actor=f.writer;app=createApp({pool:db.pool,authenticate:async()=>actor});
    const base='/v1/jobs/'+f.job.id+'/wip-workpaper/native-subcontract-retainage',get=(url:string)=>app!.inject({url,headers:{authorization:'test'}});
    async function current(){const r=await get(base+'/'+day);assert.equal(r.statusCode,200,r.body);return r.json().positions[0];}
    const bill=await current();
    assert.deepEqual([bill.billId,bill.versionId,bill.grossBillCents,bill.heldCents,bill.releasedCents,bill.remainingHeldCents,bill.incrementalCostCents],
      [f.bill.id,f.billPin.billVersionId,'5450','545','0','545','0']);
    const first=(await get(bill.holds[0].apiPath)).json().source;
    assert.equal(first.sha256,bill.holds[0].sha256);assert.equal(first.agreementReference,'SUB-WIP-221');assert.ok(first.costSource.versionId);
    const p=await f.policy();
    async function authorize(reference:string,amountCents:string){
      const r=(await f.create('retainage_release',{title:'Authorized subcontract release',documents:f.documents,policyId:p.id,policyVersionId:p.versionId,
        vendorId:f.vendor.id,...f.billPin,reference,releaseDate:day,amountCents,notes:'Authorized under written agreement SUB-WIP-221.'})).result.record;
      return r.id as string;
    }
    const a=await authorize('RELEASE-001','200');assert.equal((await current()).releasedCents,'0');
    await f.approve(a);const b=await authorize('RELEASE-002','100');await f.approve(b);
    const after=await current();assert.deepEqual([after.grossBillCents,after.heldCents,after.releasedCents,after.remainingHeldCents,after.incrementalCostCents],['5450','545','300','245','0']);
    assert.deepEqual(after.releases.map((r:any)=>[r.reference,r.amountCents,r.incrementalCostCents,r.paymentReleased]),[['RELEASE-001','200','0',false],['RELEASE-002','100','0',false]]);
    for(const r of after.releases){const pin=(await get(r.apiPath)).json().source;assert.deepEqual(pin,r);assert.equal(pin.bill.sha256,first.sha256);assert.equal(pin.documents[0].versionId,f.documents[0]!.versionId);}
    assert.deepEqual((await get(first.apiPath)).json().source,first);
    assert.deepEqual((await get(base+'/2001-01-01')).json().positions,[]);
    assert.equal((await get(after.releases[0].apiPath.replace(f.job.id,randomUUID()))).statusCode,404);
    actor={...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')};
    assert.equal((await get(base+'/'+day)).statusCode,403);assert.equal((await get(first.apiPath)).statusCode,403);
    actor=f.writer;await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'disbursements:read') WHERE id=$1",[actor.subject]);
    assert.equal((await get(after.releases[0].apiPath)).statusCode,403);
  }finally{await app?.close();await db.close();}
});
