import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';

test('accepted materials survive reviewed schedule splits and merges and transfer to installed work once at full capacity',async()=>{
  const db=await setupDatabase();
  try{
    const f=await billingFixture(db),base=f.writer;
    async function account(subject:string,rights:string[]){
      const grants=[...operatingGrants,...rights.map(right=>'commercial-schedules:'+right)];
      const m=await provisionMembership(db.owner,{issuer:'https://materials.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,
        branchIds:[...base.branchIds],grants,operator:'test',reason:'Verify stored materials'});
      return {...base,subject:m.id,grants};
    }
    const preparer=await account('preparer',['read','write','submit','review']),reviewer=await account('reviewer',['read','review']);
    const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer:preparer});
    try{
      const id=await withScope(db.owner,base,async c=>(await c.query('SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0].id);
      const schedule='/v1/contracts/'+id+'/commercial-schedule',progress='/v1/contracts/'+id+'/commercial-progress';
      async function read(url:string){const res=await app.inject({url});assert.equal(res.statusCode,200,res.body);return res.json();}
      async function request(url:string,action:string,extra:object={},actor='writer',expected=201){
        const s=await read(url),payload={action,expectedRevision:s.revision,basisSha256:s.basisSha256,expectedSha256:s.latest?.sha256??null,notes:'Checked evidence',...extra};
        const req={method:'POST' as const,url,headers:{authorization:actor,'idempotency-key':randomUUID()},payload};
        const res=await app.inject(req);assert.equal(res.statusCode,expected,res.body);return {receipt:res.json(),req};
      }
      async function approve(url:string){await request(url,'submit');return (await request(url,'accept',{},'reviewer')).receipt.event;}
      const amount=(await read(schedule)).basis.netSalesCents;
      const sow={contractAmountBasis:'net_sales',throughDate:'2026-11-01',lines:[{key:'ROOF',description:'Roof work',scheduledCents:amount}]};
      const rows=()=>withScope(db.owner,base,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.billing_version) invoice,(SELECT count(*) FROM roof_ops.cash_record) cash,(SELECT count(*) FROM roof_ops.ar_shadow_journal) journal')).rows[0]);
      const before=await rows();
      await request(schedule,'prepare',sow);await approve(schedule);
      const period=(throughDate:string,line:object)=>({throughDate,lines:[{key:'ROOF',...line}]});
      await request(progress,'prepare',period('2026-11-02',{currentCents:'15'}));await approve(progress);
      const splitSchedule={...sow,lines:[
        {key:'WEST',description:'West wing',scheduledCents:'5'},
        {key:'EAST',description:'East wing',scheduledCents:String(BigInt(amount)-5n)}
      ]};
      const taxIncluded=(await read(schedule)).basis.totalCents;
      await request(schedule,'prepare',{...sow,contractAmountBasis:'total_with_tax',lines:[{...sow.lines[0],scheduledCents:taxIncluded}]});
      await request(schedule,'submit');
      const shipment={newWorkCents:String(BigInt(amount)-25n),newStoredCents:'10',storedInstalledCents:'0',storageEvidence:{reference:'Packing slip 13',location:'Jobsite locker'}};
      for(const bad of [{...shipment,storageEvidence:null},{...shipment,storedInstalledCents:'1',installationReference:'Work log'},{...shipment,storageEvidence:{reference:'',location:'Jobsite locker'}},{...shipment,newStoredCents:'11'}]){
        await request(progress,'prepare',period('2026-11-03',bad),'writer',400);
      }
      const saved=await request(progress,'prepare',period('2026-11-03',shipment));
      assert.equal((await app.inject(saved.req)).json().replayed,true);
      await request(progress,'submit');await request(progress,'accept',{},'writer',403);
      await request(progress,'return',{},'reviewer');
      assert.equal((await read(progress)).lines[0].previousStoredCents,'0');
      await request(progress,'prepare',period('2026-11-03',shipment));const accepted=await approve(progress);
      assert.equal(accepted.lines[0].storageEvidence.reference,'Packing slip 13');
      assert.deepEqual([accepted.totals.storedCents,accepted.totals.installedCents,accepted.totals.remainingCents],['10',String(BigInt(amount)-10n),'0']);
      const transfer={newWorkCents:'0',newStoredCents:'0',storedInstalledCents:'4',storageEvidence:null,installationReference:'Field log 14'};
      const pending=await request(progress,'prepare',period('2026-11-04',transfer));
      await request(progress,'submit');
      assert.ok((await read(schedule)).acceptanceBlockedReason);
      const incompatible=await request(schedule,'accept',{},'reviewer',409);
      assert.equal(incompatible.receipt.error,'STORED_MATERIAL_BALANCE');
      await request(schedule,'return',{},'reviewer');
      await request(schedule,'prepare',splitSchedule);await request(schedule,'submit');
      assert.equal((await read(schedule)).acceptanceBlockedReason,null);
      await request(schedule,'accept',{},'reviewer');
      assert.equal((await read(progress)).canPrepare,false);
      await request(progress,'accept',{},'reviewer',409);
      assert.equal((await read(progress)).effective.sha256,accepted.sha256);
      const recon='/v1/contracts/'+id+'/commercial-reconciliation';
      const mapping=(fromKey:string,toKey:string,amountCents:string,storedCents:string)=>({fromKey,toKey,amountCents,storedCents});
      const east=String(BigInt(amount)-5n);
      const westMove=mapping('ROOF','WEST','5','4'),eastMove=mapping('ROOF','EAST',east,'6');
      const initial=await read(recon);
      assert.deepEqual([initial.totalCents,initial.totalStoredCents,initial.totalInstalledCents],[amount,'10',String(BigInt(amount)-10n)]);
      for(const mappings of [
        [{...westMove,storedCents:'5'},eastMove], // Gross matches, storage overstated.
        [westMove,{...eastMove,storedCents:'5'}], // Gross matches, storage understated.
        [{...westMove,storedCents:'6'},{...eastMove,storedCents:'4'}], // Combined totals match, one line has negative installed work.
        [{...westMove,amountCents:'6'},{...eastMove,amountCents:String(BigInt(east)-1n)}], // Combined value exceeds destination.
        [{fromKey:'ROOF',toKey:'EAST',amountCents:amount}], // Legacy format cannot erase storage.
      ])await request(recon,'prepare',{mappings},'writer',400);
      const split={mappings:[westMove,eastMove]};
      await request(recon,'prepare',split);await request(recon,'submit');await request(recon,'accept',{},'writer',403);
      await request(recon,'return',{},'reviewer');assert.equal((await read(progress)).canPrepare,false);
      await request(recon,'prepare',split);const splitAcceptance=await approve(recon);
      assert.equal((await read(progress)).effective.sha256,accepted.sha256);
      assert.deepEqual((await read(progress)).lines.map((l:any)=>[l.key,l.previousInstalledCents,l.previousStoredCents,l.remainingCents]),
        [['WEST','1','4','0'],['EAST',String(BigInt(east)-6n),'6','0']]);
      assert.equal((await app.inject(pending.req)).json().replayed,true);
      // With no intervening application, revise again and merge the two opening balances.
      await request(schedule,'prepare',sow);await approve(schedule);
      const second=await read(recon);
      assert.equal(second.priorReconciliationSha256,splitAcceptance.sha256);
      assert.deepEqual(second.sourceLines.map((l:any)=>[l.key,l.installedCents,l.storedCents]),[['WEST','1','4'],['EAST',String(BigInt(east)-6n),'6']]);
      const merge=await request(recon,'prepare',{mappings:[mapping('WEST','ROOF','5','4'),mapping('EAST','ROOF',east,'6')]});
      await approve(recon);
      assert.equal((await app.inject(merge.req)).json().replayed,true);
      const reopened=await read(progress);
      assert.deepEqual([reopened.lines[0].previousCents,reopened.lines[0].previousStoredCents,reopened.lines[0].remainingCents],[amount,'10','0']);
      await request(progress,'prepare',period('2026-11-04',{currentCents:'0'}),'writer',400);
      await request(progress,'prepare',period('2026-11-04',{...transfer,installationReference:null}),'writer',400);
      await request(progress,'prepare',period('2026-11-04',{...transfer,newWorkCents:'1'}),'writer',400);
      await request(progress,'prepare',period('2026-11-04',transfer));const part=await approve(progress);
      assert.deepEqual([part.totals.currentCents,part.totals.previousStoredCents,part.totals.storedInstalledCents,part.totals.storedCents,part.totals.toDateCents],['0','10','4','6',amount]);
      await request(progress,'prepare',period('2026-11-05',{...transfer,storedInstalledCents:'7'}),'writer',400);
      const final=await request(progress,'prepare',period('2026-11-05',{...transfer,storedInstalledCents:'6'}));await approve(progress);
      assert.equal((await app.inject(final.req)).json().replayed,true);
      const closed=await read(progress);assert.equal(closed.canPrepare,false);
      assert.deepEqual([closed.effective.totals.installedCents,closed.effective.totals.storedCents,closed.effective.totals.toDateCents],[amount,'0',amount]);
      assert.equal((await read(schedule)).acceptanceBlockedReason,null);
      const history=await read(progress+'/history');
      assert.ok(history.items.some((e:any)=>e.lines[0].installationReference==='Field log 14'));
      assert.ok(history.items.some((e:any)=>e.sha256===accepted.sha256&&e.lines[0].storageEvidence.reference==='Packing slip 13'));
      assert.deepEqual(await rows(),before);
    }finally{await app.close();}
  }finally{await db.close();}
});
