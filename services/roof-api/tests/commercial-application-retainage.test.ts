import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {operatingGrants,provisionMembership} from '../scripts/provision-identity.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {setupDatabase} from './helpers/database.js';

async function retainedContract(){
  const db=await setupDatabase(),f=await billingFixture(db);
  async function member(subject:string,rights:string[]){
    const grants=[...operatingGrants,...rights.map(s=>'commercial-schedules:'+s)];
    const user=await provisionMembership(db.owner,{issuer:'https://retainage.invalid',subject,
      tenantId:f.writer.tenantId,entityId:f.writer.entityId,branchIds:[...f.writer.branchIds],grants,operator:'fixture',reason:'Application retainage test'});
    return {...f.writer,subject:user.id,grants};
  }
  const writer=await member('writer',['read','write','submit','review']),reviewer=await member('reviewer',['read','review']);
  const id=await withScope(db.owner,f.writer,async c=>(await c.query('SELECT id FROM roof_ops.contract WHERE job_id=$1',[f.job.id])).rows[0].id);
  const app=createApp({pool:db.pool,authenticate:async token=>token==='reviewer'?reviewer:writer});
  const path=(resource:string)=>'/v1/contracts/'+id+'/commercial-'+resource;
  async function read(resource:string){
    const res=await app.inject({url:path(resource)});assert.equal(res.statusCode,200,res.body);return res.json();
  }
  async function command(resource:string,action:string,fields:object={},actor='writer',expected=201){
    const state=await read(resource);
    const req={method:'POST' as const,url:path(resource),headers:{authorization:actor,'idempotency-key':randomUUID()},
      payload:{action,expectedRevision:state.revision,expectedSha256:state.latest?.sha256??null,basisSha256:state.basisSha256,notes:'Checked values for this period',...fields}};
    const res=await app.inject(req);assert.equal(res.statusCode,expected,res.body);
    return {result:res.json(),replay:async()=>(await app.inject(req)).json(),
      retryWithNewKey:()=>app.inject({...req,headers:{...req.headers,'idempotency-key':randomUUID()}})};
  }
  async function approve(resource:string){
    await command(resource,'submit');return (await command(resource,'accept',{},'reviewer')).result.event;
  }
  const amount=(await read('schedule')).basis.netSalesCents;
  const sow={throughDate:'2026-11-01',contractAmountBasis:'net_sales',lines:[{key:'ROOF',description:'Roof',scheduledCents:amount}]};
  await command('schedule','prepare',sow);await approve('schedule');
  const financial=()=>withScope(db.owner,writer,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.billing_version) AS invoices,(SELECT count(*) FROM roof_ops.ar_shadow_journal) AS ar,(SELECT count(*) FROM roof_ops.cash_shadow_journal) AS cash')).rows[0]);
  return {read,command,approve,sow,amount,financial,close:async()=>{await app.close();await db.close();}};
}
function line(key:string,installed:string,stored='0',transfer='0'){
  return {key,newWorkCents:installed,newStoredCents:stored,storedInstalledCents:transfer,
    storageEvidence:stored!=='0'?{reference:'Receipt 42',location:'Warehouse'}:null,installationReference:transfer!=='0'?'Crew log 43':null};
}
function amounts(event:any){
  const r=event.retainage;
  return [r.previousInstalledHeldCents,r.previousStoredHeldCents,r.installedHeldCents,r.storedHeldCents,r.totalHeldCents,r.changeHeldCents,r.currentNetCents,r.netToDateCents];
}

test('retainage applies to reviewed cumulative classifications, preserves prior records and rounds across revised schedules',async()=>{
  const f=await retainedContract();
  try{
    const before=await f.financial();
    await f.command('progress','prepare',{throughDate:'2026-11-02',lines:[line('ROOF','5','6')]});
    const legacy=await f.approve('progress');
    assert.equal(legacy.retainage,undefined);
    const rates={installedBps:1000,storedBps:2500};
    const adoption={throughDate:'2026-11-03',lines:[line('ROOF','1')],retainageRates:rates};
    for(const bad of [{storedBps:2500},{...rates,installedBps:10001},{...rates,storedBps:-1},{...rates,installedBps:3.5},{...rates,installedBps:'1000'},{...rates,unknown:0}]){
      await f.command('progress','prepare',{...adoption,retainageRates:bad,acknowledgePriorRetainage:true},'writer',400);
    }
    await f.command('progress','prepare',adoption,'writer',400);
    await f.command('progress','prepare',{...adoption,acknowledgePriorRetainage:true,retainage:{totalHeldCents:'0'}},'writer',400);
    const proposed={...adoption,acknowledgePriorRetainage:true};
    const draft=await f.command('progress','prepare',proposed);
    assert.equal((await draft.replay()).replayed,true);
    await f.command('progress','submit');await f.command('progress','accept',{},'writer',403);
    await f.command('progress','return',{},'reviewer');
    assert.equal((await f.read('progress')).effective.sha256,legacy.sha256);
    await f.command('progress','prepare',proposed);const adopted=await f.approve('progress');
    assert.deepEqual(amounts(adopted),['0','0','1','2','3','3','-2','9']);
    assert.equal(adopted.retainage.acknowledgedPriorBalance,true);
    const revision={...f.sow,lines:[{key:'W',description:'West',scheduledCents:'6'},{key:'E',description:'East',scheduledCents:String(BigInt(f.amount)-6n)}]};
    await f.command('schedule','prepare',revision);await f.approve('schedule');
    assert.equal((await f.read('progress')).canPrepare,false);
    await f.command('reconciliation','prepare',{mappings:['W','E'].map(toKey=>({fromKey:'ROOF',toKey,amountCents:'6',storedCents:'3'}))});await f.approve('reconciliation');
    const opening=await f.read('progress');assert.equal(opening.effective.sha256,adopted.sha256);
    const partlyInstalled={throughDate:'2026-11-04',lines:[line('W','0','0','3'),line('E','0')]};
    await f.command('progress','prepare',{...partlyInstalled,retainageRates:{...rates,installedBps:0}},'writer',409);
    await f.command('progress','prepare',partlyInstalled);const part=await f.approve('progress');
    assert.equal(part.totals.currentCents,'0');
    assert.deepEqual(amounts(part),['1','2','1','1','2','-1','1','10']);
    assert.deepEqual([part.retainage.installedBps,part.retainage.storedBps],[1000,2500]);
    await f.command('progress','prepare',{throughDate:'2026-11-05',lines:[line('W','0'),line('E','0','0','3')]});
    const installed=await f.approve('progress');assert.deepEqual(amounts(installed),['1','1','1','0','1','-1','1','11']);
    await f.command('progress','prepare',{throughDate:'2026-11-06',lines:[line('W','0'),line('E','3')],retainageRates:rates});
    const halfCent=await f.approve('progress');assert.deepEqual(amounts(halfCent),['1','0','2','0','2','1','2','13']);
    const history=(await f.read('progress/history')).items;
    assert.deepEqual(history.find((e:any)=>e.sha256===legacy.sha256),legacy);
    assert.deepEqual(history.find((e:any)=>e.sha256===adopted.sha256),adopted);
    assert.deepEqual(await f.financial(),before);
  }finally{await f.close();}
});

test('equal installed and storage rates preserve the hold across transfer-only periods',async()=>{
  const f=await retainedContract();
  try{
    await f.command('progress','prepare',{throughDate:'2026-11-02',retainageRates:{installedBps:1000,storedBps:1000},lines:[line('ROOF','0','10')]});
    const shipment=await f.approve('progress');assert.deepEqual(amounts(shipment),['0','0','0','1','1','1','9','9']);
    // At the midpoint, both 5-cent categories would independently round up to a cent.
    for(const day of ['03','04']){
      await f.command('progress','prepare',{throughDate:'2026-11-'+day,lines:[line('ROOF','0','0','5')]});
      const e=await f.approve('progress');
      assert.deepEqual([e.totals.currentCents,e.retainage.installedHeldCents,e.retainage.storedHeldCents,e.retainage.totalHeldCents,e.retainage.currentNetCents],['0','1','0','1','0']);
    }
  }finally{await f.close();}
});

test('a completed application releases approved retainage once, including after a schedule revision',async()=>{
  const f=await retainedContract();
  try{
    const before=await f.financial(),gross=BigInt(f.amount),hold=(gross+5n)/10n;
    assert.ok(hold>125n);
    const proposed=(day:string,cents:string)=>({throughDate:'2026-11-'+day,retainageRelease:{
      amountCents:cents,condition:'Completion walkthrough accepted',authorityReference:'Owner approval RC-14'}});
    const ordinary=(day:string,work:string,storage='0',transfer='0')=>({throughDate:'2026-11-'+day,lines:[line('ROOF',work,storage,transfer)]});
    const draft=(day:string,cents:string,code=201)=>f.command('progress','prepare',proposed(day,cents),'writer',code);
    // An ongoing job can release part of its hold. Full release requires all work installed.
    await f.command('progress','prepare',{...ordinary('02',String(gross-2n)),retainageRates:{installedBps:1000,storedBps:1000}});
    await f.approve('progress');assert.equal((await f.read('progress')).canPrepareRelease,true);await draft('03',String(hold),400);
    await f.command('progress','prepare',ordinary('03','0','2'));await f.approve('progress');
    assert.equal((await f.read('progress')).canPrepareRelease,true);await draft('04',String(hold),400);
    await f.command('progress','prepare',ordinary('04','0','0','2'));const completed=await f.approve('progress');
    assert.equal(completed.retainage.totalHeldCents,String(hold));
    const eligible=await f.read('progress');assert.equal(eligible.canPrepare,false);assert.equal(eligible.canPrepareRelease,true);
    await draft('04','125',400);await draft('05','0',400);await draft('05',String(hold+1n),400);
    for(const invalid of [{condition:' '},{authorityReference:''},{amountCents:'1.25'},{previousReleasedCents:'0'}]){
      const input=proposed('05','125');
      await f.command('progress','prepare',{...input,retainageRelease:{...input.retainageRelease,...invalid}},'writer',400);
    }
    await f.command('progress','prepare',{...proposed('05','125'),lines:[line('ROOF','0')]},'writer',400);
    const firstDraft=await draft('05','125');
    assert.equal((await firstDraft.replay()).replayed,true);
    assert.equal((await firstDraft.retryWithNewKey()).statusCode,409);
    await f.command('progress','submit');await f.command('progress','accept',{},'writer',403);
    await f.command('progress','return',{},'reviewer');
    assert.equal((await f.read('progress')).effective.sha256,completed.sha256);
    await draft('05','125');await f.command('progress','submit');
    const accepted=await f.command('progress','accept',{},'reviewer');
    const part=accepted.result.event;
    assert.deepEqual(part.retainageRelease,{...proposed('05','125').retainageRelease,
      previousReleasedCents:'0',releasedToDateCents:'125',formulaHeldCents:String(hold)});
    assert.deepEqual(amounts(part),[String(hold),'0',String(hold-125n),'0',String(hold-125n),'-125','125',String(gross-hold+125n)]);
    assert.equal(part.totals.toDateCents,f.amount);assert.equal(part.totals.currentCents,'0');
    assert.equal((await accepted.replay()).event.sha256,part.sha256);
    assert.equal((await accepted.retryWithNewKey()).statusCode,409);
    // Re-allocate the full installed amount after the partial release. Prior released dollars stay released.
    await f.command('schedule','prepare',{...f.sow,lines:[{key:'BUILD',description:'Completed roof',scheduledCents:f.amount}]});
    await f.approve('schedule');assert.equal((await f.read('progress')).canPrepareRelease,false);
    await f.command('reconciliation','prepare',{mappings:[{fromKey:'ROOF',toKey:'BUILD',amountCents:f.amount}]});
    await f.approve('reconciliation');
    await draft('06',String(hold-124n),400);
    await draft('06',String(hold-125n));const final=await f.approve('progress');
    assert.equal(final.retainageRelease.releasedToDateCents,String(hold));
    assert.equal(final.retainageRelease.previousReleasedCents,'125');assert.equal(final.retainageRelease.formulaHeldCents,String(hold));
    assert.equal(final.retainage.totalHeldCents,'0');assert.equal(final.retainage.currentNetCents,String(hold-125n));
    assert.equal(final.retainage.netToDateCents,f.amount);assert.equal(final.totals.toDateCents,f.amount);
    assert.equal(final.totals.currentCents,'0');assert.equal((await f.read('progress')).canPrepareRelease,false);
    await draft('07','1',409);
    const history=(await f.read('progress/history')).items;
    for(const event of [completed,part,final])assert.deepEqual(history.find((e:any)=>e.sha256===event.sha256),event);
    assert.deepEqual(await f.financial(),before);
  }finally{await f.close();}
});

test('a mid-job release carries across a schedule revision, declining storage hold, new work and final release',async()=>{
  const f=await retainedContract();
  try{
    const financial=await f.financial(),gross=BigInt(f.amount),finalFormula=(gross+5n)/10n;
    assert.ok(gross>26000n);
    const release=(day:string,amountCents:string)=>({throughDate:'2026-11-'+day,retainageRelease:{
      condition:'Section accepted by owner',authorityReference:'Signed milestone 29',amountCents}});
    await f.command('progress','prepare',{throughDate:'2026-11-02',lines:[line('ROOF','4000','8000')],retainageRates:{installedBps:1000,storedBps:2500}});
    const opening=await f.approve('progress'),view=await f.read('progress');
    assert.equal(view.canPrepare,true);assert.equal(view.canPrepareRelease,true);assert.equal(view.releaseLimitCents,'2399');
    assert.deepEqual(amounts(opening),['0','0','400','2000','2400','2400','9600','9600']);
    await f.command('progress','prepare',release('03','2400'),'writer',400);
    await f.command('progress','prepare',{...release('03','2300'),lines:[line('ROOF','250')]},'writer',400);
    const draft=await f.command('progress','prepare',release('03','2300'));
    assert.equal((await draft.replay()).replayed,true);assert.equal((await draft.retryWithNewKey()).statusCode,409);
    await f.command('progress','submit');await f.command('progress','accept',{},'writer',403);
    await f.command('progress','return',{},'reviewer');assert.equal((await f.read('progress')).effective.sha256,opening.sha256);
    await f.command('progress','prepare',release('03','2300'));
    const partial=await f.approve('progress');
    assert.deepEqual(amounts(partial),['400','2000','0','100','100','-2300','2300','11900']);
    assert.equal(partial.totals.currentCents,'0');assert.equal(partial.totals.storedCents,'8000');assert.equal(partial.totals.toDateCents,'12000');
    const revised={...f.sow,lines:[{key:'WRAP',description:'Revised roof',scheduledCents:f.amount}]};
    await f.command('schedule','prepare',revised);await f.approve('schedule');
    assert.equal((await f.read('progress')).canPrepareRelease,false);
    await f.command('reconciliation','prepare',{mappings:[{fromKey:'ROOF',toKey:'WRAP',amountCents:'12000',storedCents:'8000'}]});
    await f.approve('reconciliation');
    await f.command('progress','prepare',{throughDate:'2026-11-04',lines:[line('WRAP','0','0','8000')]});
    const installed=await f.approve('progress');
    assert.deepEqual(amounts(installed),['0','100','0','0','0','-100','100','12000']);
    assert.equal(installed.retainage.releasedToDateCents,'2300');assert.equal(installed.totals.currentCents,'0');
    assert.equal((await f.read('progress')).canPrepareRelease,false);
    await f.command('progress','prepare',{throughDate:'2026-11-05',lines:[line('WRAP','14000')]});
    const more=await f.approve('progress');
    assert.deepEqual(amounts(more),['0','0','300','0','300','300','13700','25700']);
    assert.equal(more.retainage.releasedToDateCents,'2300');assert.equal((await f.read('progress')).releaseLimitCents,'299');
    await f.command('progress','prepare',release('06','299'));
    const second=await f.approve('progress');assert.equal(second.retainage.totalHeldCents,'1');
    assert.equal(second.retainageRelease.releasedToDateCents,'2599');assert.equal((await f.read('progress')).canPrepareRelease,false);
    await f.command('progress','prepare',{throughDate:'2026-11-07',lines:[line('WRAP',String(gross-26000n))]});
    const complete=await f.approve('progress');
    const remaining=String(finalFormula-2599n);
    assert.equal(complete.retainage.totalHeldCents,remaining);assert.equal((await f.read('progress')).releaseLimitCents,remaining);
    await f.command('progress','prepare',release('08',remaining));const final=await f.approve('progress');
    assert.equal(final.retainage.totalHeldCents,'0');assert.equal(final.retainage.netToDateCents,f.amount);
    assert.equal(final.totals.currentCents,'0');assert.equal(final.retainageRelease.releasedToDateCents,String(finalFormula));
    const history=(await f.read('progress/history')).items;
    for(const event of [opening,partial,installed,more,second,complete,final])assert.deepEqual(history.find((v:any)=>v.sha256===event.sha256),event);
    assert.deepEqual(await f.financial(),financial);
  }finally{await f.close();}
});
