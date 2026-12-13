import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {workpaperFixture,wipSaved,type V} from './helpers/wip-workpaper.js';

const O='/wip-workpaper/obligations';
const membrane={code:'PRIMARY',title:'Primary roof system',description:'Deliver the installed membrane and its waterproofing.',workCodes:['ROOF']};
const flashing={code:'EDGE',title:'Parapet detail',description:'Replace parapet flashing.',workCodes:['FLASH']};
const mapping=(facts:V)=>({action:'assign_obligations',expectedRevision:0,expectedSha256:null,factsRevision:facts.revision,factsSha256:facts.sha256,obligations:[membrane],reason:null});
test('a partial mapping identifies each covered and unassigned signed work component, then a newer contract facts edition requires explicit coverage again',async()=>{
  const f=await workpaperFixture();
  try{
    assert.equal((await f.get(O)).json().canSave,false);
    const facts=wipSaved(await f.post(f.W,f.cite)),cmd=mapping(facts),initial=(await f.get(O)).json();
    assert.deepEqual(initial.workComponents,f.clauses.slice(0,2));assert.deepEqual(initial.unassigned,initial.workComponents);assert.equal(initial.canSave,true);
    for(const obligations of [[],[{...membrane,workCodes:[]}],[membrane,{...flashing,code:membrane.code}],[membrane,{...flashing,workCodes:['roof']}],[{...membrane,workCodes:['FLASH','flash']}]])
      assert.equal((await f.post(O,{...cmd,obligations})).statusCode,400);
    for(const code of ['PRICE','SIGNOFF','OTHER'])assert.equal((await f.post(O,{...cmd,obligations:[{...membrane,workCodes:[code]}]})).statusCode,409);
    const key=randomUUID(),first=wipSaved(await f.post(O,cmd,key));
    assert.deepEqual(first.data.unassigned,[f.clauses[1]]);assert.deepEqual(first.data.obligations,[membrane]);assert.equal(first.base.sha256,f.signed.sha256);
    assert.equal((await f.get(O)).json().sourceCurrent,true);
    const next={...cmd,...fileHead(first),reason:'Separate flashing scope',obligations:[membrane,flashing]};
    const race=await Promise.all([f.post(O,next),f.post(O,{...next,obligations:[{...membrane,workCodes:['FLASH','ROOF']}]})]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[201,409]);
    const winner=wipSaved(race.find(r=>r.statusCode===201)!);assert.deepEqual(winner.data.unassigned,[]);
    const revisedFacts=wipSaved(await f.post(f.W,{...f.cite,...fileHead(facts),clauses:[...f.clauses,{code:'DRAIN',kind:'work',locator:'Addendum A',wording:'Install the roof drain.'}],reason:'Transcribed the drain scope.'}));
    const refresh=(await f.get(O)).json();assert.equal(refresh.sourceCurrent,false);assert.deepEqual(refresh.currentObligations,[]);
    assert.deepEqual(refresh.unassigned.map((w:V)=>w.code),['ROOF','FLASH','DRAIN']);assert.equal(refresh.latest.sha256,winner.sha256);
    assert.equal((await f.post(O,{...next,...fileHead(winner)})).statusCode,409);
    const assigned=wipSaved(await f.post(O,{...next,...fileHead(winner),factsRevision:revisedFacts.revision,factsSha256:revisedFacts.sha256}));
    assert.deepEqual(assigned.data.unassigned.map((w:V)=>w.code),['DRAIN']);
    assert.deepEqual((await f.get(O+'/revisions/1')).json().event,first);
    assert.equal((await f.app.inject({url:first.facts.apiPath,headers:{authorization:'writer'}})).json().event.sha256,facts.sha256);
    assert.deepEqual((await f.post(O,cmd,key)).json().event,first);
    const manifest=await financeManifest(f.db.pool,f.writer);assert.deepEqual(manifest.wipObligationEvents?.map((r:V)=>r.event.sha256),[first.sha256,winner.sha256,assigned.sha256]);
    assert.equal((await f.post(O,{...next,...fileHead(assigned),factsRevision:revisedFacts.revision,factsSha256:revisedFacts.sha256})).statusCode,409);
    const cleared=wipSaved(await f.post(O,{...next,...fileHead(assigned),factsRevision:revisedFacts.revision,factsSha256:revisedFacts.sha256,obligations:[],reason:'Controller reconsidering all obligations'}));
    assert.deepEqual(cleared.data.unassigned,refresh.unassigned);assert.equal(cleared.financialEffect,'none');
  }finally{await f.close();}
});
test('obligations retain document permissions and cannot borrow a work component after a new signed agreement replaces its authority',async()=>{
  const f=await workpaperFixture();
  try{
    const file=(await uploadDocument(f.db.pool,f.writer,{jobId:String(f.job.id),key:randomUUID(),filename:'school-roof.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSigned project obligation fixture\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const pending=wipSaved(await f.post(f.B,{...f.baseInput,...fileHead(f.signed),evidence:{kind:'job_document',documentId:file.document.id,versionId:file.version.id,sha256:file.version.sha256}}));
    const signed=wipSaved(await f.post(f.B,{action:'verify',...fileHead(pending),reviewNote:'Signed original checked'},randomUUID(),'reviewer'));
    const facts=wipSaved(await f.post(f.W,{...f.cite,baseRevision:signed.revision,baseSha256:signed.sha256})),cmd=mapping(facts);
    const initial=(await f.get(O,'restricted')).json();assert.deepEqual(initial.workComponents,[]);assert.equal(initial.canSave,false);
    assert.equal((await f.post(O,cmd,randomUUID(),'restricted')).statusCode,403);
    const a=wipSaved(await f.post(O,cmd));assert.equal((await f.get(O,'restricted')).json().latestRestricted,true);assert.equal((await f.get(O+'/revisions/1','restricted')).statusCode,403);
    const rows=(await f.get(O+'/history','restricted')).json().items;assert.deepEqual(rows,[{id:a.id,revision:1,sha256:a.sha256,restricted:true}]);
    const archive=await financeManifest(f.db.pool,f.restricted);assert.equal((archive.wipObligationEvents?.[0] as V).restricted,true);
    wipSaved(await f.post(f.B,{...f.baseInput,...fileHead(signed),contractReference:'Replacement signed contract'}));
    const stale=(await f.get(O)).json();assert.equal(stale.sourceCurrent,false);assert.equal(stale.canSave,false);assert.deepEqual(stale.workComponents,[]);
    assert.equal((await f.post(O,{...cmd,...fileHead(a),reason:'Invalid source reuse',obligations:[flashing]})).statusCode,409);
    assert.equal((await f.get(O+'/revisions/1')).json().event.sha256,a.sha256);
  }finally{await f.close();}
});
