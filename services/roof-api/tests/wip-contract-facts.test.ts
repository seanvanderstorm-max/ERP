import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {uploadDocument} from '../src/documents/service.js';
import {financeManifest} from '../src/finance/manifest.js';
import {fileHead} from './helpers/depreciation-file.js';
import {workpaperFixture,wipSaved,type V} from './helpers/wip-workpaper.js';

test('a manual commercial job records work, acceptance and price citations from independently verified signed terms, with reproducible old editions and no insurance claim',async()=>{
  const f=await workpaperFixture();
  try{
    const first=(await f.get(f.W)).json();assert.equal(first.base.sha256,f.signed.sha256);assert.equal(first.canSave,true);
    for(const change of [{baseSha256:'0'.repeat(64)},{baseRevision:1}])assert.equal((await f.post(f.W,{...f.cite,...change})).statusCode,409);
    for(const change of [{clauses:f.clauses.slice(0,2)},{clauses:[...f.clauses,{...f.clauses[0],code:'roof'}]},{notStated:[{kind:'price',reason:'Not found'}]},
      {clauses:[]},{clauses:[{...f.clauses[0],locator:''},...f.clauses.slice(1)]}])assert.equal((await f.post(f.W,{...f.cite,...change})).statusCode,400);
    const key=randomUUID(),a=wipSaved(await f.post(f.W,f.cite,key));assert.equal(a.base.originalAmountCents,'10000000');
    assert.equal(a.financialEffect,'none');assert.deepEqual(a.data.clauses,f.clauses);
    const selected=await f.app.inject({url:a.base.apiPath,headers:{authorization:'writer'}});assert.equal(selected.json().base.sha256,f.signed.sha256);
    const unchanged={...f.cite,...fileHead(a),reason:'No differences'};assert.equal((await f.post(f.W,unchanged)).statusCode,409);
    const cmd={...unchanged,clauses:f.clauses.filter(c=>c.kind!=='acceptance'),notStated:[{kind:'acceptance',reason:'Checked Schedule B against the signed original.'}],reason:'Corrected the referenced exhibit'};
    const race=await Promise.all([f.post(f.W,cmd),f.post(f.W,{...cmd,reason:'Concurrent revision'})]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[201,409]);
    const b=wipSaved(race.find(v=>v.statusCode===201)!);assert.equal(b.previousSha256,a.sha256);assert.equal(b.data.notStated[0].kind,'acceptance');
    assert.deepEqual((await f.get(f.W+'/revisions/1')).json().event,a);assert.deepEqual((await f.get(f.W+'/history?beforeRevision=2')).json().items,[a]);
    assert.equal((await f.post(f.W,f.cite,key)).json().replayed,true);
    const manifested=await financeManifest(f.db.pool,f.writer);
    assert.deepEqual(manifested.wipContractFactEvents?.map((e:V)=>e.event.sha256),[a.sha256,b.sha256]);assert.equal(manifested.jobSignedBaseEvents?.length,2);
    assert.equal((await f.get(f.W+'/revisions/1000')).statusCode,404);
  }finally{await f.close();}
});
test('a saved clause edition is readable only with its private source rights and survives a newly signed source with different wording',async()=>{
  const f=await workpaperFixture();
  try{
    const doc=(await uploadDocument(f.db.pool,f.writer,{jobId:String(f.job.id),key:randomUUID(),filename:'private-commercial-contract.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSigned private Exhibit A\n%%EOF')},{scanner:{name:'fixture',scan:async()=>'clean' as const}})).result;
    const draft=wipSaved(await f.post(f.B,{...f.baseInput,...fileHead(f.signed),evidence:{kind:'job_document',documentId:doc.document.id,versionId:doc.version.id,sha256:doc.version.sha256}}));
    assert.equal((await f.get(f.W)).json().canSave,false);assert.equal((await f.post(f.W,f.cite)).statusCode,409);
    const base=wipSaved(await f.post(f.B,{action:'verify',...fileHead(draft),reviewNote:'Checked the signed private exhibit'},randomUUID(),'reviewer'));
    assert.equal((await f.get(f.W,'restricted')).json().canSave,false);
    const cmd={...f.cite,baseRevision:base.revision,baseSha256:base.sha256};assert.equal((await f.post(f.W,cmd,randomUUID(),'restricted')).statusCode,403);
    const key=randomUUID(),s=wipSaved(await f.post(f.W,cmd,key));const limited=(await f.get(f.W,'restricted')).json();
    assert.equal(limited.latest,null);assert.equal(limited.latestRestricted,true);assert.equal(limited.sha256,s.sha256);
    assert.equal((await f.get(f.W+'/revisions/1','restricted')).statusCode,403);const history=(await f.get(f.W+'/history','restricted')).json();
    assert.deepEqual(history.items,[{id:s.id,revision:1,sha256:s.sha256,restricted:true}]);
    const archive=await financeManifest(f.db.pool,f.restricted);assert.equal((archive.wipContractFactEvents?.[0] as V).restricted,true);assert.ok(!JSON.stringify(archive).includes('Replace parapet flashing.'));
    const newSource=wipSaved(await f.post(f.B,{...f.baseInput,...fileHead(base),contractReference:'Successor 36',originalAmountCents:'11000000'}));
    const next=wipSaved(await f.post(f.B,{action:'verify',...fileHead(newSource),reviewNote:'Independent successor review'},randomUUID(),'reviewer'));
    assert.equal((await f.get(f.W,'restricted')).json().canSave,true);
    const nextClauses=f.clauses.map(c=>c.kind==='price'?{...c,wording:'New price $110,000.'}:c);
    const revised=wipSaved(await f.post(f.W,{...cmd,...fileHead(s),clauses:nextClauses,baseRevision:next.revision,baseSha256:next.sha256,reason:'New signed agreement'},randomUUID(),'restricted'));
    assert.equal(revised.base.sha256,next.sha256);assert.equal((await f.get(f.W+'/revisions/1')).json().event.base.sha256,base.sha256);
  }finally{await f.close();}
});
