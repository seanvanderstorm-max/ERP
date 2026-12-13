import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {proposalHash} from '../src/proposals/presentation.js';
import {evidenceCommand} from '../src/supplement-evidence/service.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('supplement package preview pins current evidence and active variance coverage for one manually entered supplement',async()=>{
  const f=await manualClaimFixture();
  try {
    const data={title:'Flashing scope',reference:'SUP-1',description:'Replace flashing',status:'draft',requestedCents:'0',responseCents:null,observedDate:'',notes:''};
    const makeSupplement=async(title:string)=>(await supplementCommand(f.db.pool,f.writer,'create',{
      claimId:f.claim.id,claimRevision:f.claim.revision,data:{...data,title}
    },randomUUID())).result;
    const original=await makeSupplement(data.title),id=original.record.id;
    const path='/v1/supplements/'+id+'/package-preview';
    const fetchPreview=(actor='reader')=>f.app.inject({url:path,headers:{authorization:actor}});
    const preview=async()=>{
      const response=await fetchPreview();
      assert.equal(response.statusCode,200,response.body);
      const result=response.json();
      assert.equal(result.sourceSha256,proposalHash(result.report));
      return result;
    };
    const initial=await preview(),empty=initial.report;
    assert.deepEqual([empty.format,empty.delivery,empty.financialEffect],['roofus-supplement-package-v1','not_sent','none']);
    assert.deepEqual([empty.job.id,empty.claim.id,empty.supplement.id,empty.supplement.sha256,empty.supplement.versionId],
      [f.job.id,f.claim.id,id,proposalHash(original.record),original.versionId]);
    assert.deepEqual([empty.supplement.requestedCents,empty.supplement.responseCents],['0',null]);
    assert.deepEqual([empty.coverage.status,empty.coverage.linkCount,empty.coverage.reversalCount,empty.coverage.grossLinkedCents,
      empty.coverage.reversedCents,empty.coverage.activeLinkedCents,empty.coverage.remainingRequestedCents,empty.coverage.activeLines],
      ['unlinked',0,0,null,null,null,'0',[]]);
    assert.deepEqual(empty.evidence,{count:0,statusCounts:{needed:0,gathering:0,obtained:0,not_needed:0},items:[]});
    const hidden=await fetchPreview('offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const evData={title:'Flashing photos',category:'Photos',status:'needed',dueDate:'',notes:'Before replacement'};
    const addEvidence=(supplementId:string,supplementRevision:number,title=evData.title)=>evidenceCommand(f.db.pool,f.writer,'create',{
      supplementId,supplementRevision,data:{...evData,title}
    },randomUUID());
    const other=await makeSupplement('Other supplement on this claim');
    await addEvidence(other.record.id,other.record.revision,'Private evidence for other scope');
    assert.equal((await preview()).sourceSha256,initial.sourceSha256);
    const item=(await addEvidence(id,original.record.revision)).result;
    const withEvidence=await preview();
    assert.notEqual(withEvidence.sourceSha256,initial.sourceSha256);
    const firstEvidence=withEvidence.report.evidence.items[0];
    assert.deepEqual([firstEvidence.id,firstEvidence.versionId,firstEvidence.sha256,firstEvidence.sourceStale],
      [item.record.id,item.versionId,proposalHash(item.record),false]);
    const current=(await supplementCommand(f.db.pool,f.writer,'update',{data:{...data,requestedCents:'100',responseCents:'0'}},randomUUID(),id,original.record.revision)).result;
    const refreshed=(await evidenceCommand(f.db.pool,f.writer,'update',{data:{...evData,status:'obtained',notes:'Photos checked in person'}},
      randomUUID(),item.record.id,item.record.revision)).result;
    const updated=await preview();
    assert.notEqual(updated.sourceSha256,withEvidence.sourceSha256);
    assert.deepEqual([updated.report.supplement.requestedCents,updated.report.supplement.responseCents,updated.report.coverage.remainingRequestedCents],['100','0','100']);
    const evidence=updated.report.evidence;
    assert.deepEqual([evidence.count,evidence.statusCounts,evidence.items.length],[1,{needed:0,gathering:0,obtained:1,not_needed:0},1]);
    assert.deepEqual([evidence.items[0].sha256,evidence.items[0].revision,evidence.items[0].notes,evidence.items[0].sourceStale,
      evidence.items[0].supplementRevision,evidence.items[0].supplementVersionId],[proposalHash(refreshed.record),2,'Photos checked in person',true,1,original.versionId]);

    const event=async(suffix:string,payload:object,actor='writer')=>{
      const res=await f.post(suffix,payload,randomUUID(),actor);
      assert.equal(res.statusCode,201,res.body);
      return res.json().event;
    };
    const pins={expectedRevision:0,expectedSha256:null,claimSha256:empty.claim.sha256,sourceReference:'Reviewed estimate',estimateDate:f.day};
    const line={code:'FL',description:'Replace flashing'};
    const carrier=await event('/carrier-estimate',{...pins,lines:[{...line,amountCents:'20'}]});
    const roofer=await event('/contractor-scope',{...pins,lines:[{...line,amountCents:'100'}]});
    const draft=await event('/variance-worksheet',{action:'prepare',expectedRevision:0,expectedSha256:null,carrierSha256:carrier.sha256,contractorSha256:roofer.sha256,
      decisions:[{code:'FL',disposition:'pursue_supplement',note:'Flashing labor'}]});
    const worksheet=await event('/variance-worksheet',{action:'approve',expectedRevision:draft.revision,expectedSha256:draft.sha256},'reviewer');
    const linkUrl='/v1/supplements/'+id+'/worksheet-links';
    const postLink=(suffix:string,payload:object)=>f.app.inject({method:'POST',url:linkUrl+suffix,payload,
      headers:{authorization:'writer','idempotency-key':randomUUID()}});
    const supplementPin={supplementRevision:current.record.revision,supplementSha256:proposalHash(current.record)};
    const linked=await postLink('',{...supplementPin,expectedRevision:0,worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256,codes:['FL']});
    assert.equal(linked.statusCode,201,linked.body);
    const link=linked.json().event;
    const active=await preview(),coverage=active.report.coverage;
    assert.notEqual(active.sourceSha256,updated.sourceSha256);
    assert.deepEqual([coverage.status,coverage.grossLinkedCents,coverage.activeLinkedCents,coverage.remainingRequestedCents,
      coverage.activeLines.length,coverage.linkCount,coverage.reversalCount],['linked','80','80','20',1,1,0]);
    assert.deepEqual(coverage.activeLines[0],{code:'FL',description:line.description,amountCents:'80',linkId:link.id,linkRevision:link.revision,
      worksheetRevision:worksheet.revision,worksheetSha256:worksheet.sha256});
    const reversed=await postLink('/reversals',{...supplementPin,expectedRevision:link.revision,expectedCorrectionRevision:0,
      linkId:link.id,linkSha256:link.sha256,reason:'Wrong supplement'});
    assert.equal(reversed.statusCode,201,reversed.body);
    const final=await preview(),net=final.report.coverage;
    assert.notEqual(final.sourceSha256,active.sourceSha256);
    assert.notEqual(net.journalSha256,coverage.journalSha256);
    assert.deepEqual([net.status,net.linkCount,net.reversalCount,net.grossLinkedCents,net.reversedCents,net.activeLinkedCents,
      net.remainingRequestedCents,net.activeLines],['all_reversed',1,1,'80','80','0','100',[]]);
    assert.equal((await preview()).sourceSha256,final.sourceSha256);
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'supplements:read') WHERE id=$1",[f.writer.subject]);
    assert.equal((await fetchPreview('writer')).statusCode,403);
  } finally {await f.close();}
});
