import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {withScope} from '../src/db/scope.js';
import {claimsManifest} from '../src/claims/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('a reviewed code match consumes both exact source lines, survives revisions and can be withdrawn with retained evidence',async()=>{
  const f=await manualClaimFixture();
  try {
    const path='/scope-matches',input={expectedRevision:0,expectedSha256:null,claimSha256:(await f.get('/carrier-estimate')).json().claimSha256,
      sourceReference:'Scope estimate',estimateDate:f.day};
    const line=(code:string,amountCents:string,roofLocation?:string)=>({code,description:code+' scope',amountCents,...(roofLocation?{roofLocation}:{})});
    const carrier=[line('CARRIER','3200','North'),line('SAME','120')],contractor=[line('ROOFER','4100','North'),line('OTHER','500'),line('SAME','125')];
    const c=await f.post('/carrier-estimate',{...input,lines:carrier});assert.equal(c.statusCode,201,c.body);
    const r=await f.post('/contractor-scope',{...input,lines:contractor});assert.equal(r.statusCode,201,r.body);
    const current=async()=>(await f.get(path,'reader')).json();
    const initial=await current(),a=initial.carrierCandidates[0].key,b=initial.contractorCandidates.find((i:{line:{code:string}})=>i.line.code==='ROOFER').key;
    assert.deepEqual(initial.matches,[]);assert.equal(initial.carrierCandidates.length,1);
    assert.equal(Object.hasOwn(await claimsManifest(f.db.pool,f.writer),'scopeMatches'),false);
    const body={action:'match',expectedRevision:0,expectedSha256:null,carrierSha256:c.json().event.sha256,contractorSha256:r.json().event.sha256,
      carrierKey:a,contractorKey:b,basis:'Code descriptions and north roof plan support the match.'},key=randomUUID();
    assert.equal((await f.post(path,body,randomUUID(),'reader')).statusCode,403);
    assert.ok([403,404].includes((await f.get(path,'offsite')).statusCode));
    assert.equal((await f.post(path,{...body,contractorKey:'SAME'})).statusCode,409);
    const results=await Promise.all([f.post(path,body,key),f.post(path,body,key)]);
    assert.deepEqual(results.map(v=>v.statusCode).sort(),[200,201]);
    const first=results[0]!.json().event;
    const active=await current();assert.equal(active.matches.length,1);
    const match=active.matches[0];
    assert.deepEqual([match.carrier.line,match.contractor.line,match.differenceCents,match.reviewedBy,match.status],[carrier[0],contractor[0],'900',f.writer.subject,'active']);
    assert.deepEqual(active.carrierCandidates,[]);assert.deepEqual(active.contractorCandidates.map((x:{key:string})=>x.key),['OTHER']);
    assert.equal((await f.post(path,{...body,contractorKey:'OTHER',expectedRevision:1,expectedSha256:first.sha256})).statusCode,409);
    const edition=await f.post('/contractor-scope',{...input,expectedRevision:1,expectedSha256:r.json().event.sha256,sourceReference:'Corrected quantities',
      lines:[line('ROOFER','4160','North'),...contractor.slice(1)]});
    assert.equal(edition.statusCode,201,edition.body);
    const changed=await current();assert.equal(changed.matches.length,0);assert.equal(changed.carrierCandidates.length,1);
    const history=async()=>(await f.get(path+'/history','reader')).json().items;
    assert.deepEqual([(await history())[0].status,(await history())[0].differenceCents],['stale','900']);
    assert.equal((await f.post(path,{...body,expectedRevision:1,expectedSha256:first.sha256})).statusCode,409);
    const withdraw={action:'withdraw',expectedRevision:1,expectedSha256:first.sha256,matchId:first.id,basis:'Old estimate was corrected by carrier.'},withdrawKey=randomUUID();
    const reversed=await f.post(path,withdraw,withdrawKey,'reviewer');assert.equal(reversed.statusCode,201,reversed.body);
    assert.equal((await f.post(path,withdraw,withdrawKey,'reviewer')).statusCode,200);
    const old=(await history())[0];assert.equal(old.status,'withdrawn');assert.equal(old.withdrawal.basis,withdraw.basis);assert.equal(old.withdrawal.actor,f.reviewer.subject);
    const again={...body,contractorSha256:edition.json().event.sha256,expectedRevision:2,expectedSha256:reversed.json().event.sha256};
    const contenders=await Promise.all([f.post(path,again),f.post(path,{...again,contractorKey:'OTHER'})]);
    assert.deepEqual(contenders.map(v=>v.statusCode).sort(),[201,409]);
    assert.equal((await current()).matches.length,1);
    const seen=(await claimsManifest(f.db.pool,f.writer)).scopeMatches;
    assert.deepEqual(seen?.map(e=>e.event.action),['match','withdraw','match']);
    await withScope(f.db.owner,f.writer,client=>client.query(`UPDATE roof_ops.claim_scope_match_event SET event=jsonb_set(event,'{basis}',to_jsonb('Changed retained evidence'::text)) WHERE id=$1`,[first.id]));
    assert.equal((await f.get(path)).statusCode,503);
  } finally {await f.close();}
});
