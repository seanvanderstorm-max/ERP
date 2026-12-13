import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {forecastFixture} from './helpers/wip-forecast-detail.js';
import {wipSaved,type V} from './helpers/wip-workpaper.js';

async function lossFixture(){
  const f=await forecastFixture();try{
    const L='/wip-workpaper/loss-reviews/'+f.cutoff,state=async(who='writer')=>(await f.get(L,who)).json();
    const queue=(status:string,who='writer',extra='')=>f.app.inject({url:'/v1/branches/'+f.job.branchId+'/wip-loss-reviews?status='+status+extra,headers:{authorization:who}});
    const price=wipSaved(await f.post(f.B,f.bridgeCommand((await f.get(f.B)).json())));
    const make=async(v:string)=>wipSaved(await f.post(f.F,f.prepare(await f.forecastState(),{labor:{remainingEstimateCents:v,eligibleRemainingEstimateCents:'0',basis:'Verified crew and subcontract forecast.'}})));
    const proof={kind:'external_reference',reference:'Controller loss review workpaper',sha256:'a'.repeat(64)};
    const route=(s:V)=>({action:'route_loss',expectedRevision:s.revision,expectedSha256:s.sha256,priceRevision:s.candidate.price.revision,priceSha256:s.candidate.price.sha256,
      forecastRevision:s.candidate.forecast.revision,forecastSha256:s.candidate.forecast.sha256,owner:'Commercial controller',routedDate:f.cutoff,dueDate:'2025-11-15',
      reason:'Expected cost exceeds the signed contract.',evidence:proof});
    const review=(r:V)=>({action:'review_loss',...fileHead(r),targetId:r.id,targetSha256:r.sha256,reviewDate:'2025-11-05',treatment:'refer_for_accounting_review',reason:'Reviewed the exposure and requested a separate accounting assessment.',evidence:proof});
    return {...f,L,state,queue,price,make,route,review};
  }catch(e){await f.close();throw e;}
}
test('a forecast loss routes once to an assigned controller, needs an independent dated disposition, and preserves the original exposure after later changes',async()=>{
  const f=await lossFixture();try{
    assert.equal((await f.state()).candidateState,'missing_basis');
    const zero=await f.make('100000'),gain=await f.state();assert.equal(gain.canRoute,false);assert.equal(gain.candidate.exposureCents,'0');assert.equal((await f.post(f.L,f.route(gain))).statusCode,409);
    const loss=await f.make('7282700'),s=await f.state();assert.equal(s.canRoute,true);assert.equal(s.candidate.marginCents,'-600000');assert.equal(s.candidate.exposureCents,'600000');
    const cmd=f.route(s),key=randomUUID();assert.equal((await f.post(f.L,{...cmd,forecastRevision:zero.revision,forecastSha256:zero.sha256})).statusCode,409);
    const a=wipSaved(await f.post(f.L,cmd,key));assert.equal(a.position.forecast.sha256,loss.sha256);assert.equal(a.owner,'Commercial controller');assert.equal(a.financialEffect,'none');
    const active=(await f.queue('open')).json();assert.equal(active.items.length,1);assert.equal(active.items[0].jobId,f.job.id);assert.equal(active.items[0].source.sha256,a.sha256);
    assert.equal((await f.state()).canReview,false);assert.equal((await f.state('reviewer')).canReview,true);
    const review=f.review(a);assert.equal((await f.post(f.L,review)).statusCode,409);assert.equal((await f.post(f.L,{...review,reviewDate:'2025-10-01'},randomUUID(),'reviewer')).statusCode,400);
    const revised=await f.make('7582700');assert.equal((await f.state()).canRoute,false);assert.equal((await f.state()).candidate.forecast.sha256,revised.sha256);
    const race=await Promise.all([f.post(f.L,review,randomUUID(),'reviewer'),f.post(f.L,{...review,treatment:'monitor_loss'},randomUUID(),'reviewer')]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const b=race.find(r=>r.statusCode===201)!.json().event;assert.equal(b.exposureCents,'600000');assert.equal(b.target.sha256,a.sha256);assert.notEqual(b.actor,a.actor);
    assert.equal((await f.queue('open')).json().items.length,0);assert.equal((await f.queue('reviewed')).json().items[0].source.sha256,b.sha256);
    const news=await f.state();assert.equal(news.canRoute,true);const second=wipSaved(await f.post(f.L,f.route(news)));assert.equal(second.exposureCents,'900000');
    const firstPage=(await f.queue('all','writer','&limit=1')).json(),next=(await f.queue('all','writer','&limit=1&afterId='+firstPage.nextAfterId)).json();assert.equal(next.items.length,1);assert.notEqual(firstPage.items[0].lossId,next.items[0].lossId);
    assert.deepEqual((await f.get(f.L+'/revisions/1')).json().event,a);assert.deepEqual((await f.post(f.L,cmd,key)).json().event,a);
    const archive=await financeManifest(f.db.pool,f.writer);assert.deepEqual(archive.wipLossReviewEvents?.map((i:V)=>i.event.sha256),[a.sha256,b.sha256,second.sha256]);
  }finally{await f.close();}
});
test('private evidence cannot be read from the job or branch loss queue without source rights, and a reviewed gross loss cannot be routed a second time under the same sources',async()=>{
  const f=await lossFixture();try{
    await f.make('7000000');const file=(await uploadDocument(f.db.pool,f.writer,{jobId:f.job.id,key:randomUUID(),filename:'loss.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.4\nPrivate controller source\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const cmd={...f.route(await f.state()),owner:'Private controller name',evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}};
    const a=wipSaved(await f.post(f.L,cmd));assert.deepEqual((await f.state('restricted')).items,[]);assert.deepEqual((await f.queue('open','restricted')).json().items,[]);
    assert.equal((await f.get(f.L+'/revisions/1','restricted')).json().event,null);assert.equal((await f.state('restricted')).canReview,false);
    wipSaved(await f.post(f.L,f.review(a),randomUUID(),'reviewer'));const old=await f.state();assert.equal(old.canRoute,false);assert.equal((await f.post(f.L,f.route(old))).statusCode,409);
  }finally{await f.close();}
});
