import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {ageMovements,agingDate,type HoldMovement} from '../src/commercial/retainage-aging.js';
import {createApp} from '../src/http/app.js';
import {contractCommand} from '../src/contracts/service.js';
import {operatingGrants,provisionMembership} from '../scripts/provision-identity.js';
import {acceptance,contractFixture,newJob} from './helpers/contract-fixture.js';
import {setupDatabase} from './helpers/database.js';

test('bucket edges, oldest-first reductions, and integer cents beyond Number precision',()=>{
  const data=(id:string,date:string,changeCents:string):HoldMovement=>({sourceId:id,sourceSha256:id,heldSince:date,
    sourceReference:id,approvedAt:date+'T12:00:00.000Z',changeCents});
  const r=ageMovements('2026-05-01',[
    data('A','2026-01-30','900719925474099300'),data('B','2026-01-31','31'),data('C','2026-03-02','32'),
    data('D','2026-04-01','33'),data('E','2026-04-19','-900719925474099299')]);
  assert.deepEqual(r.buckets.map(b=>b.heldCents),['33','32','31','1']);
  assert.equal(r.heldCents,'97');assert.equal(r.items[0]!.sourceId,'A');
  assert.throws(()=>agingDate('2026-02-30'));assert.throws(()=>agingDate('3000-01-01'));
});

test('protected customer aging replays approvals at a cutoff through a partial release',async()=>{
  const db=await setupDatabase();
  let app:ReturnType<typeof createApp>|undefined;
  try{
    const f=await contractFixture(db),r=(await f.record()).result.record;
    await contractCommand(db.pool,f.reviewer,'accept',acceptance(r),'age-contract-accept',r.id,1,f.contractOptions);
    await contractCommand(db.pool,f.ctx,'convert',newJob('AGING-1'),'age-job',r.id,2,f.contractOptions);
    async function member(subject:string,rights:string[]) {
      const grants=[...operatingGrants,...rights.map(g=>'commercial-schedules:'+g)];
      const user=await provisionMembership(db.owner,{issuer:'https://aging.example.test',subject,tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,
        branchIds:[...f.ctx.branchIds],grants,operator:'fixture',reason:'Synthetic cutoff report'});
      return {...f.ctx,subject:user.id,grants};
    }
    const writer=await member('writer',['read','write','submit']),reviewer=await member('reviewer',['read','review']);
    let acting=writer;app=createApp({pool:db.pool,authenticate:async()=>acting});
    const today=new Date().toISOString().slice(0,10),ago=(days:number)=>new Date(Date.parse(today)-days*86400000).toISOString().slice(0,10);
    const source='/v1/contracts/'+r.id+'/commercial-';
    const get=async(path:string)=>{const result=await app!.inject({url:path});assert.equal(result.statusCode,200,result.body);return result.json();};
    const aging=(d:string)=>get('/v1/contracts/'+r.id+'/retainage-aging?asOf='+d);
    async function change(kind:string,action:string,fields:object={}) {
      acting=action==='accept'?reviewer:writer;
      const state=await get(source+kind),response=await app!.inject({url:source+kind,method:'POST',
        headers:{'idempotency-key':randomUUID()},payload:{action,notes:'Synthetic approved progress evidence',
          expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,basisSha256:state.basisSha256,...fields}});
      assert.equal(response.statusCode,201,response.body);return response.json().event;
    }
    async function approve(kind:string){await change(kind,'submit');return change(kind,'accept');}
    const initial=await get(source+'schedule');
    await change('schedule','prepare',{throughDate:ago(100),contractAmountBasis:'net_sales',
      lines:[{key:'ROOF',description:'Roof',scheduledCents:initial.basis.netSalesCents}]});await approve('schedule');
    await change('progress','prepare',{throughDate:ago(95),lines:[{key:'ROOF',currentCents:'1000'}],retainageRates:{installedBps:1000,storedBps:1000}});
    assert.equal((await aging(today)).totalHeldCents,'0');
    const origin=await approve('progress');
    await change('progress','prepare',{throughDate:ago(15),lines:[{key:'ROOF',currentCents:'500'}]});await approve('progress');
    await change('progress','prepare',{throughDate:ago(1),retainageRelease:{amountCents:'25',condition:'Roof inspection completed',authorityReference:'AUTH-1'}});
    await approve('progress');
    const report=await aging(today);assert.equal(report.jobId,initial.basis.jobId);
    assert.deepEqual(report.buckets.map((b:any)=>b.heldCents),['50','0','0','75']);
    assert.equal(report.positions[0].items[0].sourceSha256,origin.sha256);
    assert.equal(report.positions[0].movements[2].changeCents,'-25');
    assert.equal((await aging(ago(1))).totalHeldCents,'0');
    acting={...writer,grants:writer.grants.filter(g=>g!=='commercial-schedules:read')};
    assert.equal((await app.inject({url:'/v1/contracts/'+r.id+'/retainage-aging?asOf='+today})).statusCode,403);
  }finally{await app?.close();await db.close();}
});
