import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {claimCommand} from '../src/claims/service.js';
import {databaseEnvironment} from '../src/config.js';
import {withScope} from '../src/db/scope.js';
import {createApp} from '../src/http/app.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('selected positive approved claim variances link up to the requested amount and stay consumed across revisions',async()=>{
  const f=await manualClaimFixture();
  try {
    const sheet='/variance-worksheet',scope='/contractor-scope',carrier='/carrier-estimate';
    const data={title:'Extra roof work',reference:'',description:'',requestedCents:'198',responseCents:null,status:'draft',observedDate:'',notes:''};
    const supplement=async(requestedCents:string,status='draft',claimId=f.claim.id)=>
      (await supplementCommand(f.db.pool,f.writer,'create',{claimId,claimRevision:1,data:{...data,requestedCents,status}},randomUUID())).result.record;
    const primary=await supplement('198'),alternative=await supplement('900'),small=await supplement('102'),submitted=await supplement('900','submitted');
    const foreignClaim=(await claimCommand(f.db.pool,f.writer,'create',{
      jobId:f.job.id,jobRevision:f.job.revision,data:{...f.claimData,claimReference:'SECOND-UNRELATED-CLAIM'}
    },randomUUID())).result.record;
    const foreign=await supplement('900','draft',foreignClaim.id);
    const url=(id:string)=>'/v1/supplements/'+id+'/worksheet-links';
    const get=(id:string,suffix='',actor='writer')=>f.app.inject({url:url(id)+suffix,headers:{authorization:actor}});
    const post=(id:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({
      method:'POST',url:url(id),payload,headers:{authorization:actor,'idempotency-key':key}
    });
    const counts=()=>withScope(f.db.pool,f.writer,async c=>(await c.query(`SELECT
        (SELECT count(*)::int FROM roof_ops.ar_shadow_journal) AS ar,
        (SELECT count(*)::int FROM roof_ops.cash_shadow_journal) AS cash,
        (SELECT count(*)::int FROM roof_ops.billing_record) AS billing,
        (SELECT count(*)::int FROM roof_ops.claim_collection_observation) AS collections`)).rows[0]);
    const beforeCounts=await counts();
    const read=async(id:string)=>{
      const response=await get(id,'','reader');
      assert.equal(response.statusCode,200,response.body);
      return response.json();
    };
    const empty=await read(primary.id);
    assert.deepEqual([empty.worksheet,empty.eligibleLines,empty.linkedCents,empty.remainingCents,empty.revision],[null,[],'0','198',0]);
    const input={sourceReference:'Original estimate',estimateDate:f.day,expectedRevision:0,expectedSha256:null,
      claimSha256:(await f.get(carrier)).json().claimSha256};
    const line=(code:string,amountCents:string)=>({code,description:code+' work',amountCents});
    const contractorLines=[line('ROOF','203'),line('EDGE','200'),line('VENT','40'),line('FLASH','95'),line('CAP','96'),line('ZERO','0')];
    const carrierEstimate=await f.post(carrier,{...input,lines:[line('ROOF','100'),line('EDGE','250'),line('VENT','0')]});
    const contractorEstimate=await f.post(scope,{...input,lines:contractorLines});
    assert.equal(carrierEstimate.statusCode,201,carrierEstimate.body);
    assert.equal(contractorEstimate.statusCode,201,contractorEstimate.body);
    const contractorSource=contractorEstimate.json().event;
    const decisions=contractorLines.map(({code})=>({code,disposition:code==='VENT'?'accept_difference':'pursue_supplement',note:code+' reviewed'}));
    const prepare=async(expectedRevision:number,expectedSha256:string|null,contractorSha256:string)=>{
      const response=await f.post(sheet,{action:'prepare',expectedRevision,expectedSha256,
        carrierSha256:carrierEstimate.json().event.sha256,contractorSha256,decisions});
      assert.equal(response.statusCode,201,response.body);
      return response.json().event;
    };
    const approve=async(prepared:{revision:number;sha256:string})=>{
      const response=await f.post(sheet,{action:'approve',expectedRevision:prepared.revision,expectedSha256:prepared.sha256},randomUUID(),'reviewer');
      assert.equal(response.statusCode,201,response.body);
      return response.json().event;
    };
    const command=(state:{revision:number;supplement:{revision:number;sha256:string}},worksheet:{revision:number;sha256:string},codes:string[])=>({
      expectedRevision:state.revision,worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256,
      supplementRevision:state.supplement.revision,supplementSha256:state.supplement.sha256,codes
    });
    const draft=await prepare(0,null,contractorSource.sha256);
    assert.equal((await post(primary.id,command(empty,draft,['ROOF']))).statusCode,409);
    const approved=await approve(draft);
    const approvedState=await read(primary.id);
    assert.deepEqual(approvedState.eligibleLines.map((l:{code:string})=>l.code).sort(),['CAP','FLASH','ROOF']);
    for(const code of ['ZERO','EDGE','VENT']){
      assert.equal((await post(primary.id,command(approvedState,approved,[code]))).statusCode,409,code);
    }
    for(const id of [small.id,submitted.id,foreign.id]){
      const result=await post(id,command(await read(id),approved,['ROOF']));
      assert.equal(result.statusCode,409,result.body);
    }
    const body=command(approvedState,approved,['ROOF']);
    assert.equal((await post(primary.id,body,randomUUID(),'reader')).statusCode,403);
    const hidden=await get(primary.id,'/history','offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const key=randomUUID();
    const beforeManifest=await supplementsManifest(f.db.pool,f.writer);
    const saved=await post(primary.id,body,key);
    assert.equal(saved.statusCode,201,saved.body);
    const link=saved.json().event;
    assert.deepEqual([link.coveredCents,link.previouslyLinkedCents,link.lines.map((l:{code:string})=>l.code),link.worksheet.sha256,link.supplement.sha256],
      ['103','0',['ROOF'],approved.sha256,approvedState.supplement.sha256]);
    assert.notEqual((await supplementsManifest(f.db.pool,f.writer)).sha256,beforeManifest.sha256);
    const replay=await post(primary.id,body,key);
    assert.equal(replay.statusCode,200,replay.body);
    assert.deepEqual(replay.json(),{event:link,replayed:true});
    assert.equal((await post(primary.id,{...body,codes:['FLASH']},key)).statusCode,409);
    const afterFirst=await read(primary.id);
    assert.deepEqual([afterFirst.linkedCents,afterFirst.remainingCents],['103','95']);
    assert.equal((await post(primary.id,command(afterFirst,approved,['CAP']))).statusCode,409);
    assert.equal((await post(alternative.id,command(await read(alternative.id),approved,['ROOF']))).statusCode,409);

    const changed=await f.post(scope,{...input,expectedRevision:contractorSource.revision,expectedSha256:contractorSource.sha256,
      sourceReference:'Revised contractor estimate',lines:contractorLines.map(l=>l.code==='ROOF'?{...l,amountCents:'240'}:l)});
    assert.equal(changed.statusCode,201,changed.body);
    const oldSelection=command(afterFirst,approved,['FLASH']);
    assert.equal((await post(primary.id,oldSelection)).statusCode,409);
    const next=await approve(await prepare(approved.revision,approved.sha256,changed.json().event.sha256));
    assert.equal((await post(primary.id,oldSelection)).statusCode,409);
    const revisedAlternative=await read(alternative.id);
    assert.equal(revisedAlternative.eligibleLines.some((l:{code:string})=>l.code==='ROOF'),false);
    assert.equal((await post(alternative.id,command(revisedAlternative,next,['ROOF']))).statusCode,409);
    const beforeEdit=command(await read(primary.id),next,['FLASH']);
    await supplementCommand(f.db.pool,f.writer,'update',{data:{...data,title:'Revised extra roof work'}},randomUUID(),primary.id,primary.revision);
    assert.equal((await post(primary.id,beforeEdit)).statusCode,409);
    const finalLink=await post(primary.id,command(await read(primary.id),next,['FLASH']));
    assert.equal(finalLink.statusCode,201,finalLink.body);
    assert.deepEqual([finalLink.json().event.previouslyLinkedCents,finalLink.json().event.coveredCents],['103','95']);
    const atLimit=await read(primary.id);
    assert.deepEqual([atLimit.linkedCents,atLimit.remainingCents],['198','0']);
    const history=await get(primary.id,'/history');
    assert.equal(history.statusCode,200,history.body);
    assert.deepEqual(history.json().items.map((i:{event:{sha256:string}})=>i.event.sha256),[finalLink.json().event.sha256,link.sha256]);
    assert.equal(history.json().items[1].worksheetSuperseded,true);
    assert.equal(history.json().items[1].supplementSuperseded,true);

    const contenders=await Promise.all([alternative.id,small.id].map(async id=>({id,body:command(await read(id),next,['CAP'])})));
    const workers=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const app=createApp({pool:workers,authenticate:async()=>f.writer});
    try {
      const responses=await Promise.all(contenders.map(({id,body:payload})=>app.inject({
        method:'POST',url:url(id),payload,headers:{authorization:'writer','idempotency-key':randomUUID()}
      })));
      assert.deepEqual(responses.map(r=>r.statusCode).sort(),[201,409],responses.map(r=>r.body).join(' '));
    } finally {await app.close();await workers.end();}
    const [alternativeAfter,smallAfter]=await Promise.all([read(alternative.id),read(small.id)]);
    assert.deepEqual([alternativeAfter.linkedCents,smallAfter.linkedCents].sort(),['0','96']);
    assert.deepEqual(await counts(),beforeCounts);
  } finally {await f.close();}
});
