import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {Pool} from 'pg';
import {editRecord} from '../src/commands/receipt.js';
import {databaseEnvironment} from '../src/config.js';
import {createApp} from '../src/http/app.js';
import {proposalHash} from '../src/proposals/presentation.js';
import {evidenceCommand} from '../src/supplement-evidence/service.js';
import {supplementsManifest} from '../src/supplements/manifest.js';
import {supplementCommand} from '../src/supplements/service.js';
import {manualClaimFixture} from './helpers/manual-claim-fixture.js';

test('package editions freeze the preview while source data changes, serialize competing saves and retain historical replay after archive',async()=>{
  const f=await manualClaimFixture();
  try {
    const data={title:'Ridge cap adjustment',reference:'',description:'Ridge caps',status:'draft',requestedCents:'12005',
      responseCents:null,observedDate:'',notes:''};
    const created=(await supplementCommand(f.db.pool,f.writer,'create',{claimId:f.claim.id,claimRevision:1,data},randomUUID())).result;
    const id=created.record.id,base='/v1/supplements/'+id;
    const path=base+'/package-editions';
    const get=(url:string,actor='reader')=>f.app.inject({url,headers:{authorization:actor}});
    const post=(payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({method:'POST',url:path,payload,
      headers:{authorization:actor,'idempotency-key':key}});
    const preview=async()=>{
      const res=await get(base+'/package-preview');
      assert.equal(res.statusCode,200,res.body);
      const result=res.json();
      assert.equal(proposalHash(result.report),result.sourceSha256);
      return result;
    };
    const firstPreview=await preview();
    const list=await get(path);
    assert.equal(list.statusCode,200,list.body);
    assert.deepEqual([list.json().supplementId,list.json().revision,list.json().currentSourceSha256,list.json().items,list.json().nextBeforeRevision],
      [id,0,firstPreview.sourceSha256,[],null]);
    const hidden=await get(path,'offsite');
    assert.ok([403,404].includes(hidden.statusCode),hidden.body);
    const firstBody={expectedRevision:0,expectedSha256:null,sourceSha256:firstPreview.sourceSha256,note:'First package from manual intake'};
    assert.equal((await post(firstBody,randomUUID(),'reader')).statusCode,403);
    for(const note of ['  ','x'.repeat(501)]){
      const invalid=await post({...firstBody,note});
      assert.equal(invalid.statusCode,400,invalid.body);
    }
    assert.equal((await post({...firstBody,sourceSha256:'f'.repeat(64)})).statusCode,409);
    const before=await supplementsManifest(f.db.pool,f.writer);
    const key=randomUUID(),saved=await post(firstBody,key);
    assert.equal(saved.statusCode,201,saved.body);
    const first=saved.json().edition;
    assert.equal(saved.json().replayed,false);
    assert.deepEqual(first.report,firstPreview.report);
    assert.deepEqual([first.revision,first.previousSha256,first.sourceSha256,first.note,first.actor,first.supplementVersionId],
      [1,null,firstPreview.sourceSha256,firstBody.note,f.writer.subject,created.versionId]);
    const {sha256,...frozen}=first;
    assert.equal(sha256,proposalHash(frozen));
    const retained=await supplementsManifest(f.db.pool,f.writer);
    assert.notEqual(before.sha256,retained.sha256);
    assert.ok('packageEditions' in retained&&Array.isArray(retained.packageEditions)&&retained.packageEditions.length===1);
    assert.deepEqual((await get(path+'/1')).json().edition,{...first,sourceChanged:false});
    const secondBody={expectedRevision:1,expectedSha256:sha256,sourceSha256:first.sourceSha256,note:'Edited evidence package'};
    const unchanged=await post(secondBody);
    assert.equal(unchanged.statusCode,409,unchanged.body);
    assert.equal((await post({...firstBody,note:'Reused key'},key)).statusCode,409);

    const evidence={title:'Site measurement',category:'Scope',status:'obtained',dueDate:'',notes:'Independent ridge measurement.'};
    await evidenceCommand(f.db.pool,f.writer,'create',{supplementId:id,supplementRevision:1,data:evidence},randomUUID());
    const current=await preview();
    assert.notEqual(current.sourceSha256,first.sourceSha256);
    assert.deepEqual([current.report.evidence.count,first.report.evidence.count],[1,0]);
    const inspected=await get(path+'/1');
    assert.equal(inspected.statusCode,200,inspected.body);
    assert.equal(inspected.json().currentSourceSha256,current.sourceSha256);
    assert.deepEqual(inspected.json().edition,{...first,sourceChanged:true});
    assert.equal((await post(secondBody)).statusCode,409);
    const historicalRetry=await post(firstBody,key);
    assert.equal(historicalRetry.statusCode,200,historicalRetry.body);
    assert.deepEqual(historicalRetry.json(),{edition:first,replayed:true});
    const next={...secondBody,sourceSha256:current.sourceSha256};
    assert.equal((await post({...next,expectedSha256:'f'.repeat(64)})).statusCode,409);
    const pool=new Pool({connectionString:databaseEnvironment().databaseUrl,max:4});
    const workers=createApp({pool,authenticate:async token=>token==='reviewer'?f.reviewer:f.writer});
    let second;
    try {
      const attempts=await Promise.all(['writer','reviewer'].map(actor=>workers.inject({url:path,method:'POST',
        payload:{...next,note:'Saved by '+actor},headers:{authorization:actor,'idempotency-key':randomUUID()}})));
      assert.deepEqual(attempts.map(r=>r.statusCode).sort(),[201,409],attempts.map(r=>r.body).join(' '));
      second=attempts.find(r=>r.statusCode===201)!.json().edition;
    } finally {await workers.close();await pool.end();}
    assert.deepEqual([second.revision,second.previousSha256,second.sourceSha256,second.report],[2,first.sha256,current.sourceSha256,current.report]);
    assert.deepEqual((await get(path+'/2')).json().edition,{...second,sourceChanged:false});
    const summaries=(await get(path)).json();
    assert.deepEqual(summaries.items.map((e:{revision:number;sourceChanged:boolean})=>[e.revision,e.sourceChanged]),[[2,false],[1,true]]);
    assert.deepEqual((await get(path+'?beforeRevision=2')).json().items,[summaries.items[1]]);
    const persisted=await supplementsManifest(f.db.pool,f.writer);
    assert.ok('packageEditions' in persisted&&Array.isArray(persisted.packageEditions)&&persisted.packageEditions.length===2);
    assert.deepEqual(await supplementsManifest(f.db.pool,f.writer),persisted);

    await editRecord(f.db.pool,f.writer,{kind:'jobs',id:f.job.id,expectedRevision:f.job.revision,payload:{state:'archived'}});
    const archived=await preview();
    const denied=await post({expectedRevision:2,expectedSha256:second.sha256,sourceSha256:archived.sourceSha256,note:'After archive'});
    assert.equal(denied.statusCode,409,denied.body);
    assert.deepEqual((await post(firstBody,key)).json(),{edition:first,replayed:true});
    assert.deepEqual((await get(path+'/1')).json().edition,{...first,sourceChanged:true});
    const rights=await f.db.pool.query("SELECT has_table_privilege(current_user,'roof_ops.supplement_package_edition','UPDATE') AS edits,has_table_privilege(current_user,'roof_ops.supplement_package_edition','DELETE') AS deletes");
    assert.deepEqual(rights.rows[0],{edits:false,deletes:false});
  } finally {await f.close();}
});
