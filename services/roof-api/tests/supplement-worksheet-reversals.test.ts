import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

type Fixture=Awaited<ReturnType<typeof manualClaimFixture>>;
type Link={id:string;revision:number;sha256:string};
type State={revision:number;correctionRevision:number;supplement:Link;worksheet:Link;
  eligibleLines:{code:string}[];linkedCents:string;remainingCents:string};

async function approveWorksheet(f:Fixture){
  const origin={sourceReference:'Fresh manual roofing estimate',estimateDate:f.day,expectedRevision:0,expectedSha256:null,
    claimSha256:(await f.get('/carrier-estimate')).json().claimSha256};
  const items=[{code:'CAP',amountCents:'20'},{code:'EDGE',amountCents:'111'},{code:'VENT',amountCents:'224'}];
  const lines=items.map(item=>({...item,description:item.code+' roofing labor'}));
  const carrier=await f.post('/carrier-estimate',{...origin,lines:lines.map(line=>({...line,amountCents:'0'}))});
  const roofer=await f.post('/contractor-scope',{...origin,lines});
  assert.equal(carrier.statusCode,201,carrier.body);
  assert.equal(roofer.statusCode,201,roofer.body);
  const prepared=await f.post('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,
    carrierSha256:carrier.json().event.sha256,contractorSha256:roofer.json().event.sha256,
    decisions:items.map(({code})=>({code,disposition:'pursue_supplement',note:'Confirm '+code+' labor'}))});
  assert.equal(prepared.statusCode,201,prepared.body);
  const original=prepared.json().event;
  const approved=await f.post('/variance-worksheet',{action:'approve',expectedRevision:original.revision,expectedSha256:original.sha256},randomUUID(),'reviewer');
  assert.equal(approved.statusCode,201,approved.body);
}
const newLink=(state:State,codes:string[])=>({expectedRevision:state.revision,supplementRevision:state.supplement.revision,
  supplementSha256:state.supplement.sha256,worksheetRevision:state.worksheet.revision,worksheetSha256:state.worksheet.sha256,codes});
const reversal=(state:State,link:Link,reason:string)=>({expectedRevision:state.revision,expectedCorrectionRevision:state.correctionRevision,
  supplementRevision:state.supplement.revision,supplementSha256:state.supplement.sha256,linkId:link.id,linkSha256:link.sha256,reason});

test('a whole draft link can be reversed, recovered and reused exactly once without posting amounts',async()=>{
  const f=await manualClaimFixture();
  try {
    await approveWorksheet(f);
    const data={title:'Extra roof work',status:'draft',reference:'',description:'',notes:'',observedDate:'',requestedCents:'355',responseCents:null};
    const createDraft=async(title:string)=>(await supplementCommand(f.db.pool,f.writer,'create',{
      claimId:f.claim.id,claimRevision:f.claim.revision,data:{...data,title}
    },randomUUID())).result.record;
    const first=await createDraft('Initial supplement'),second=await createDraft('Supplement A'),third=await createDraft('Supplement B');
    const url=(id:string,suffix='')=>'/v1/supplements/'+id+'/worksheet-links'+suffix;
    const get=(id:string,suffix='',actor='reader')=>f.app.inject({url:url(id,suffix),headers:{authorization:actor}});
    const state=async(id:string):Promise<State>=>{
      const res=await get(id);
      assert.equal(res.statusCode,200,res.body);
      return res.json();
    };
    const post=(id:string,suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({
      url:url(id,suffix),method:'POST',payload,headers:{authorization:actor,'idempotency-key':key}
    });
    const financialRows=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
      (SELECT count(*) FROM roof_ops.billing_record) billing, (SELECT count(*) FROM roof_ops.ar_shadow_journal) ar,
      (SELECT count(*) FROM roof_ops.cash_shadow_journal) cash, (SELECT count(*) FROM roof_ops.claim_collection_observation) collections`)).rows[0]);
    const financialBefore=await financialRows();
    const originalState=await state(first.id);
    assert.equal(originalState.correctionRevision,0);
    const key=randomUUID(),capBody=newLink(originalState,['CAP']);
    const capResponse=await post(first.id,'',capBody,key);
    assert.equal(capResponse.statusCode,201,capResponse.body);
    const cap=capResponse.json().event;
    const legacy=await supplementsManifest(f.db.pool,f.writer);
    const expectedLegacy={records:legacy.records,versions:legacy.versions,commands:legacy.commands,worksheetLinks:[
      {event:cap,requestKey:key,requestSha256:proposalHash({supplementId:first.id,...capBody})}
    ]};
    assert.deepEqual(legacy,{...expectedLegacy,sha256:proposalHash(expectedLegacy)});
    const groupedResponse=await post(first.id,'',newLink(await state(first.id),['EDGE','VENT']));
    assert.equal(groupedResponse.statusCode,201,groupedResponse.body);
    const grouped=groupedResponse.json().event;
    const full=await state(first.id);
    assert.deepEqual([full.linkedCents,full.remainingCents,full.correctionRevision],['355','0',0]);
    const path='/reversals',reason='Roof labor belongs on the other draft';
    const reverse=reversal(full,grouped,reason),reverseKey=randomUUID();
    const invalid=await post(first.id,path,{...reverse,reason:'  '});
    assert.equal(invalid.statusCode,400,invalid.body);
    const partial=await post(first.id,path,{...reverse,codes:['EDGE']});
    assert.equal(partial.statusCode,400,partial.body);
    assert.equal((await post(first.id,path,reverse,randomUUID(),'reader')).statusCode,403);
    const denied=await get(first.id,'/reversals/history','offsite');
    assert.ok([403,404].includes(denied.statusCode),denied.body);
    const crossDraft=await post(second.id,path,reversal(await state(second.id),grouped,reason));
    assert.ok([404,409].includes(crossDraft.statusCode),crossDraft.body);

    const result=await post(first.id,path,reverse,reverseKey);
    assert.equal(result.statusCode,201,result.body);
    const reversed=result.json().event;
    assert.deepEqual([reversed.linkId,reversed.linkSha256,reversed.linkRevision,reversed.afterLinkRevision,
      reversed.correctionRevision,reversed.coveredCents,reversed.reason,reversed.actor,reversed.lines],
      [grouped.id,grouped.sha256,grouped.revision,full.revision,1,'335',reason,f.writer.subject,grouped.lines]);
    const corrected=await state(first.id);
    assert.deepEqual([corrected.revision,corrected.correctionRevision,corrected.linkedCents,corrected.remainingCents],[full.revision,1,'20','335']);
    assert.deepEqual(corrected.eligibleLines.map(l=>l.code).sort(),['EDGE','VENT']);
    const retry=await post(first.id,path,reverse,reverseKey);
    assert.equal(retry.statusCode,200,retry.body);
    assert.deepEqual(retry.json(),{event:reversed,replayed:true});
    assert.equal((await post(first.id,path,{...reverse,reason:'Changed reason'},reverseKey)).statusCode,409);
    assert.equal((await post(first.id,path,reversal(corrected,grouped,reason))).statusCode,409);
    const staleCap=reversal(full,cap,'This decision used an older balance');
    assert.equal((await post(first.id,path,staleCap)).statusCode,409);
    const relinkResponse=await post(first.id,'',newLink(corrected,['EDGE']));
    assert.equal(relinkResponse.statusCode,201,relinkResponse.body);
    const relink=relinkResponse.json().event;
    assert.deepEqual([relink.previouslyLinkedCents,relink.coveredCents],['20','111']);
    const afterRelink=await state(first.id);
    assert.deepEqual([afterRelink.linkedCents,afterRelink.remainingCents],['131','224']);

    const workerPool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const workers=createApp({pool:workerPool,authenticate:async()=>f.writer});
    let winner:string;
    try {
      const drafts=[second.id,third.id];
      const commands=await Promise.all(drafts.map(async id=>newLink(await state(id),['VENT'])));
      const outcomes=await Promise.all(drafts.map((id,i)=>workers.inject({url:url(id),method:'POST',payload:commands[i],
        headers:{authorization:'writer','idempotency-key':randomUUID()}})));
      assert.deepEqual(outcomes.map(r=>r.statusCode).sort(),[201,409],outcomes.map(r=>r.body).join(' '));
      winner=drafts[outcomes.findIndex(r=>r.statusCode===201)]!;
    } finally {await workers.close();await workerPool.end();}
    assert.equal((await state(winner)).linkedCents,'224');
    const history=await get(first.id,'/history');
    assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items.map((r:{event:Link})=>r.event),[relink,grouped,cap]);
    assert.deepEqual(history.json().items[1].reversal,reversed);
    assert.equal(history.json().items[2].reversal,null);
    const corrections=await get(first.id,'/reversals/history');
    assert.equal(corrections.statusCode,200,corrections.body);
    assert.deepEqual(corrections.json().items,[reversed]);
    const manifest=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(manifest.sha256,legacy.sha256);
    assert.deepEqual(await supplementsManifest(f.db.pool,f.writer),manifest);
    await supplementCommand(f.db.pool,f.writer,'update',{data:{...data,status:'submitted'}},randomUUID(),first.id,first.revision);
    assert.equal((await post(first.id,path,reversal(await state(first.id),cap,'Submitted in error'))).statusCode,409);
    assert.deepEqual((await post(first.id,path,reverse,reverseKey)).json(),{event:reversed,replayed:true});
    assert.deepEqual(await financialRows(),financialBefore);
  } finally {await f.close();}
});
