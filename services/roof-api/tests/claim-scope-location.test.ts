import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {supplementCommand} from '../src/supplements/service.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('roof locations distinguish repeated scope codes through worksheet approval and supplement allocations',async()=>{
  const f=await manualClaimFixture();
  try {
    const carrier='/carrier-estimate',contractor='/contractor-scope',sheet='/variance-worksheet';
    const claimSha256=(await f.get(carrier)).json().claimSha256;
    const base={claimSha256,estimateDate:f.day,sourceReference:'Roof scope sheets'};
    const item=(code:string,amountCents:string,roofLocation?:string)=>({code,amountCents,description:'Work item '+code,...(roofLocation?{roofLocation}:{})});
    async function save(path:string,lines:ReturnType<typeof item>[]){
      const head=(await f.get(path)).json();
      const response=await f.post(path,{...base,expectedRevision:head.revision,expectedSha256:head.latest?.sha256??null,lines});
      assert.equal(response.statusCode,201,response.body);return response.json().event;
    }
    async function approve(){
      const comparison=(await f.get('/scope-comparison')).json();
      const prev=(await f.get(sheet)).json().latest;
      const decisions=comparison.lines.map((r:{code:string})=>({code:r.code,disposition:'pursue_supplement',note:'The scopes differ at this location'}));
      const draft=await f.post(sheet,{action:'prepare',expectedRevision:prev?.revision??0,expectedSha256:prev?.sha256??null,
        carrierSha256:comparison.carrier.sha256,contractorSha256:comparison.contractor.sha256,decisions});
      assert.equal(draft.statusCode,201,draft.body);
      const review=await f.post(sheet,{action:'approve',expectedRevision:draft.json().event.revision,
        expectedSha256:draft.json().event.sha256},randomUUID(),'reviewer');
      assert.equal(review.statusCode,201,review.body);return review.json().event;
    }
    async function allocation(title:string){
      const supplement=(await supplementCommand(f.db.pool,f.writer,'create',{claimId:f.claim.id,claimRevision:1,
        data:{title,reference:'',description:'',requestedCents:'5000',responseCents:null,status:'draft',observedDate:'',notes:''}},randomUUID())).result.record;
      const url='/v1/supplements/'+supplement.id+'/worksheet-links';
      const state=async()=>(await f.app.inject({url,headers:{authorization:'writer'}})).json();
      async function link(codes:string[]){
        const basis=await state();
        return f.app.inject({method:'POST',url,headers:{authorization:'writer','idempotency-key':randomUUID()},
          payload:{expectedRevision:basis.revision,supplementRevision:basis.supplement.revision,supplementSha256:basis.supplement.sha256,
            worksheetRevision:basis.worksheet.revision,worksheetSha256:basis.worksheet.sha256,codes}});
      }
      return {state,link};
    }
    const legacy=await allocation('Earlier unlocated allocation'),located=await allocation('Located scope');
    await save(carrier,[item('FLASH','100')]);await save(contractor,[item('FLASH','200')]);
    const historic=await approve();
    assert.equal(Object.hasOwn(historic.lines[0],'sourceCode'),false);
    const consumed=await legacy.link(['FLASH']);assert.equal(consumed.statusCode,201,consumed.body);
    const legacyAllocation=consumed.json().event;

    const oldCarrier=(await f.get(carrier)).json().latest,original=item('FIELD','100','North Slope');
    for(const duplicate of [item('FIELD','90',' ＮＯＲＴＨ  slope '), item('FIELD','10')]){
      for(const lines of [[original,duplicate],[duplicate,original]]){
        const rejected=await f.post(carrier,{...base,expectedRevision:1,expectedSha256:oldCarrier.sha256,lines});
        assert.equal(rejected.statusCode,400,rejected.body);
      }
    }
    await save(carrier,[original,item('FIELD','40','South @ garage'),item('FLASH','75','Rear')]);
    await save(contractor,[item('FIELD','130','north   SLOPE'),item('FIELD','90','South @ garage'),item('FLASH','150','rear')]);
    const report=(await f.get('/scope-comparison','reader')).json();
    const north='FIELD@'+Buffer.from('north slope').toString('hex'),south='FIELD@'+Buffer.from('south @ garage').toString('hex');
    const flash='FLASH@'+Buffer.from('rear').toString('hex');
    const northRow=report.lines.find((r:{code:string})=>r.code===north);
    assert.deepEqual([northRow.sourceCode,northRow.roofLocation,northRow.carrier.code,northRow.contractor.code,
      northRow.contractor.roofLocation,northRow.differenceCents],['FIELD','North Slope','FIELD','FIELD','north   SLOPE','30']);
    assert.deepEqual(report.lines.map((r:{code:string})=>r.code).sort(),[north,south,flash].sort());assert.equal(report.differenceCents,'155');
    const qualified=await approve();assert.equal(qualified.lines.find((r:{code:string})=>r.code===south).differenceCents,'50');
    const available=(await located.state()).eligibleLines.map((r:{code:string})=>r.code);
    assert.deepEqual(available.sort(),[north,south].sort());
    assert.equal((await located.link([flash])).statusCode,409);
    const northLink=await located.link([north]);assert.equal(northLink.statusCode,201,northLink.body);assert.equal(northLink.json().event.coveredCents,'30');
    assert.equal((await located.link([north])).statusCode,409);
    const southLink=await located.link([south]);assert.equal(southLink.statusCode,201,southLink.body);assert.equal(southLink.json().event.coveredCents,'50');
    const manifest=await supplementsManifest(f.db.pool,f.writer);
    assert.deepEqual(manifest.worksheetLinks?.find(r=>r.event.id===legacyAllocation.id)?.event,legacyAllocation);
    assert.ok((await f.get(sheet+'/history','reader')).json().items.some((r:{sha256:string})=>r.sha256===historic.sha256));
  } finally {await f.close();}
});
