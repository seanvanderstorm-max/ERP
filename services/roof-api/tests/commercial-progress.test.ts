import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {createApp} from '../src/http/app.js';
import {withScope} from '../src/db/scope.js';
import {setupDatabase} from './helpers/database.js';
import {billingFixture} from './helpers/billing-fixture.js';
import {provisionMembership,operatingGrants} from '../scripts/provision-identity.js';

test('accepted installed work carries into later periods exactly once against the reviewed schedule',async()=>{
  const db=await setupDatabase();
  try{
    const fixture=await billingFixture(db),base=fixture.writer;
    const accounts=[];
    for(const [subject,permissions] of [['preparer',['read','write','submit','review']],['reviewer',['read','review']]] as const){
      const grants=[...operatingGrants,...permissions.map(g=>'commercial-schedules:'+g)];
      const m=await provisionMembership(db.owner,{issuer:'https://commercial-progress.invalid',subject,tenantId:base.tenantId,entityId:base.entityId,
        branchIds:[...base.branchIds],grants,operator:'test',reason:'Smoke test of scoped commercial applications'});
      accounts.push({...base,subject:m.id,grants});
    }
    const [writer,reviewer]=accounts;
    const app=createApp({pool:db.pool,authenticate:async authorization=>authorization==='reviewer'?reviewer!:authorization==='ungranted'?base:authorization==='otherbranch'?{...writer!,branchIds:[]}:writer!});
    try{
      const record=await withScope(db.owner,base,async c=>(await c.query('SELECT id,delivery_id FROM roof_ops.contract WHERE job_id=$1',[fixture.job.id])).rows[0]);
      const contractUrl='/v1/contracts/'+record.id;
      const url=contractUrl+'/commercial-progress',sov=contractUrl+'/commercial-schedule';
      async function get(endpoint=url,token='writer'){
        const res=await app.inject({url:endpoint,headers:{authorization:token}});assert.equal(res.statusCode,200,res.body);return res.json();
      }
      const post=(endpoint:string,command:object,token='writer',key:string=randomUUID())=>app.inject({method:'POST',url:endpoint,headers:{authorization:token,'idempotency-key':key},payload:command});
      const command=(s:any,action:string)=>({action,expectedRevision:s.revision,basisSha256:s.basisSha256,expectedSha256:s.latest?.sha256??null,notes:'Checked synthetic work report'});
      async function success(endpoint:string,body:object,token='writer'){
        const result=await post(endpoint,body,token);assert.equal(result.statusCode,201,result.body);return result.json().event;
      }
      async function schedule(contractAmountBasis='net_sales'){
        const s=await get(sov),contract=BigInt(contractAmountBasis==='net_sales'?s.basis.netSalesCents:s.basis.totalCents);
        await success(sov,{...command(s,'prepare'),contractAmountBasis,throughDate:'2026-11-01',
          lines:[{key:'LAB',description:'Installation',scheduledCents:'100'},{key:'TRIM',description:'Trim',scheduledCents:String(contract-100n)}]});
        await success(sov,command(await get(sov),'submit'));await success(sov,command(await get(sov),'accept'),'reviewer');
      }
      const draft=(s:any,throughDate:string,first:string,second:string)=>({...command(s,'prepare'),throughDate,lines:[{key:'LAB',currentCents:first},{key:'TRIM',currentCents:second}]});
      const financialRows=()=>withScope(db.owner,base,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.contract_version) contract, (SELECT count(*) FROM roof_ops.billing_version) bills, (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,(SELECT count(*) FROM roof_ops.cash_record) cash')).rows[0]);
      const original=await financialRows(),empty=await get();
      assert.equal(empty.canPrepare,false);assert.equal(empty.scheduleSha256,null);
      assert.equal((await app.inject({url,headers:{authorization:'ungranted'}})).statusCode,403);
      assert.equal((await app.inject({url,headers:{authorization:'otherbranch'}})).statusCode,404);
      await schedule();
      const s=await get();assert.equal(s.canPrepare,true);
      const p=draft(s,'2026-11-03','70','50'),key=randomUUID();
      for(const invalid of [draft(s,'2026-10-31','1','0'),draft(s,'2026-11-03','101','0'),draft(s,'2026-11-03','0','0'),{...p,lines:p.lines.slice(1)},{...p,lines:[p.lines[0],p.lines[0]]},{...p,lines:[{key:'LAB',currentCents:1},p.lines[1]]}]){
        assert.equal((await post(url,invalid)).statusCode,400);
      }
      const first=await post(url,p,'writer',key);assert.equal(first.statusCode,201,first.body);
      assert.equal((await post(url,p,'writer',key)).json().replayed,true);
      assert.equal((await post(url,{...p,notes:'Modified attempt'},'writer',key)).statusCode,409);
      const submitted=command(await get(),'submit');
      const parallel=await Promise.all([post(url,submitted),post(url,submitted)]);assert.deepEqual(parallel.map(r=>r.statusCode).sort(),[201,409]);
      const inReview=await get();assert.equal(inReview.effective,null);assert.equal(inReview.lines[0].previousCents,'0');
      assert.equal((await post(url,command(inReview,'accept'))).statusCode,403);
      await success(url,command(inReview,'return'),'reviewer');
      await success(url,draft(await get(),'2026-11-03','65','55'));await success(url,command(await get(),'submit'));
      const accepted=await success(url,command(await get(),'accept'),'reviewer');
      assert.equal(accepted.applicationNumber,1);assert.equal(accepted.totals.currentCents,'120');
      const next=await get();assert.equal(next.lines[0].previousCents,'65');assert.equal(next.lines[0].remainingCents,'35');
      assert.equal((await post(url,draft(next,'2026-11-03','1','0'))).statusCode,400);
      assert.equal((await post(url,draft(next,'2026-11-12','36','0'))).statusCode,400);
      const second=await success(url,draft(next,'2026-11-12','35','50'));
      assert.equal(second.applicationNumber,2);assert.equal(second.totals.previousCents,'120');assert.equal(second.totals.toDateCents,'205');
      assert.equal((await get()).effective.sha256,accepted.sha256);
      await success(url,command(await get(),'submit'));await success(url,command(await get(),'accept'),'reviewer');
      assert.equal((await get()).lines[0].remainingCents,'0');const page=await get(url+'/history?limit=2');assert.equal(page.items.length,2);
      assert.equal((await get(url+'/history?beforeRevision='+page.nextBeforeRevision+'&limit=2')).items[0].revision,page.items[1].revision-1);
      await schedule();const changed=await get();
      assert.equal(changed.canPrepare,false);assert.equal(changed.lines.length,0);assert.ok(changed.blockedReason);
      assert.equal(changed.effective.totals.toDateCents,'205');assert.ok((await get(url+'/history')).items.length>=6);
      assert.equal((await post(url,draft(changed,'2026-11-14','1','0'))).statusCode,409);
      const recon=contractUrl+'/commercial-reconciliation',unmapped=await get(recon);
      assert.equal(unmapped.needed,true);assert.equal(unmapped.totalCents,'205');
      assert.deepEqual(unmapped.sourceLines.map((l:any)=>l.acceptedCents),['100','105']);
      const mapping=(fromKey:string,toKey:string,amountCents:string)=>({fromKey,toKey,amountCents});
      const moves=[mapping('LAB','LAB','70'),mapping('LAB','TRIM','30'),mapping('TRIM','LAB','10'),mapping('TRIM','TRIM','95')];
      const prep=(r:any,mappings:object[])=>({...command(r,'prepare'),mappings});
      for(const invalid of [moves.slice(1),[...moves,moves[0]!],[mapping('LAB','LAB','100'),mapping('TRIM','LAB','105')],[mapping('LAB','LAB','0')], [mapping('OLD','TRIM','205')]]){
        assert.equal((await post(recon,prep(unmapped,invalid))).statusCode,400);
      }
      const mapKey=randomUUID(),request=prep(unmapped,moves),firstMap=await post(recon,request,'writer',mapKey);
      assert.equal(firstMap.statusCode,201,firstMap.body);
      assert.equal((await post(recon,request,'writer',mapKey)).json().replayed,true);
      const large=await app.inject({method:'POST',url:recon,headers:{authorization:'writer','content-type':'application/json','idempotency-key':mapKey},payload:' '.repeat(270000)+JSON.stringify(request)});
      assert.equal(large.statusCode,200,large.body);
      assert.equal((await post(recon,{...request,notes:'Same key, changed request'},'writer',mapKey)).statusCode,409);
      const submitMap=command(await get(recon),'submit');
      const racing=await Promise.all([post(recon,submitMap),post(recon,submitMap)]);
      assert.deepEqual(racing.map(r=>r.statusCode).sort(),[201,409]);
      assert.equal((await post(recon,command(await get(recon),'accept'))).statusCode,403);
      await success(recon,command(await get(recon),'return'),'reviewer');
      assert.equal((await get()).canPrepare,false);
      await success(recon,prep(await get(recon),moves));
      await success(recon,command(await get(recon),'submit'));
      const recB=await success(recon,command(await get(recon),'accept'),'reviewer');
      const mapped=await get();assert.equal(mapped.reconciliationSha256,recB.sha256);
      assert.deepEqual(mapped.lines.map((l:any)=>l.previousCents),['80','125']);
      assert.equal(mapped.effective.sha256,changed.effective.sha256);
      assert.equal((await post(url,draft(mapped,'2026-11-12','1','1'))).statusCode,400);
      assert.equal((await post(url,draft(mapped,'2026-11-14','21','0'))).statusCode,400);
      await schedule();const again=await get(recon);
      assert.equal(again.needed,true);assert.equal(again.sourceScheduleRevision,recB.targetScheduleRevision);
      assert.deepEqual(again.sourceLines.map((l:any)=>l.acceptedCents),['80','125']);
      assert.equal((await post(recon,request)).statusCode,409);
      await success(recon,prep(again,[mapping('LAB','TRIM','80'),mapping('TRIM','LAB','20'),mapping('TRIM','TRIM','105')]));
      await success(recon,command(await get(recon),'submit'));await success(recon,command(await get(recon),'accept'),'reviewer');
      const after=await get(),app3=await success(url,draft(after,'2026-11-14','1','2'));
      assert.deepEqual(after.lines.map((l:any)=>l.previousCents),['20','185']);
      assert.equal(app3.applicationNumber,3);assert.equal(app3.totals.previousCents,'205');
      await success(url,command(await get(),'submit'));await success(url,command(await get(),'accept'),'reviewer');
      const carried=await get();assert.equal(carried.effective.totals.toDateCents,'208');assert.equal(carried.reconciliationSha256,null);
      assert.deepEqual(carried.lines.map((l:any)=>l.previousCents),['21','187']);
      await schedule();
      const pending=await get(recon);
      await success(recon,prep(pending,[mapping('LAB','LAB','21'),mapping('TRIM','TRIM','187')]));
      await success(recon,command(await get(recon),'submit'));
      const oldDecision=command(await get(recon),'accept');
      await schedule('total_with_tax');
      const differentlyTaxed=await get(recon);assert.equal(differentlyTaxed.canPrepare,false);assert.ok(differentlyTaxed.blockedReason);
      assert.equal((await post(recon,oldDecision,'reviewer')).statusCode,409);
      assert.equal((await get()).blockedReason!==null,true);
      const mapHistory=await get(recon+'/history?limit=1');
      assert.equal((await get(recon+'/history?limit=1&beforeRevision='+mapHistory.nextBeforeRevision)).items[0].revision,mapHistory.items[0].revision-1);
      assert.deepEqual(await financialRows(),original);
      await db.owner.query('UPDATE roof_ops.identity_member SET grants=array_remove(grants,$2) WHERE id=$1',[writer!.subject,'commercial-schedules:read']);
      assert.equal((await app.inject({url:url+'/history',headers:{authorization:'writer'}})).statusCode,403);
      assert.equal((await app.inject({url:recon+'/history',headers:{authorization:'writer'}})).statusCode,403);
      await withScope(db.owner,base,c=>c.query('UPDATE roof_ops.delivery SET access_revoked_at=clock_timestamp() WHERE id=$1',[record.delivery_id]));
      assert.equal((await app.inject({url:url+'/history',headers:{authorization:'reviewer'}})).statusCode,409);
      assert.equal((await app.inject({url:recon+'/history',headers:{authorization:'reviewer'}})).statusCode,409);
    }finally{await app.close();}
  }finally{await db.close();}
});
