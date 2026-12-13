import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {withScope} from '../src/db/scope.js';
import {depreciationFixture} from './helpers/depreciation-file.js';

test('open a real depreciation file from the selected sourced ceiling, retaining its original complete carrier statement when the current carrier numbers change',async()=>{
  const f=await depreciationFixture();
  try{
    const initial=(await f.get(f.F)).json();assert.equal(initial.file,null);assert.equal(initial.canOpen,false);assert.equal(initial.latestStatement,null);
    assert.deepEqual((await f.get(f.F+'/sources')).json(),{items:[],nextBeforeRevision:null});assert.equal((await f.get(f.F+'/statement')).statusCode,404);
    assert.equal((await f.get('/handoff')).json().report.depreciationFile,undefined);assert.equal((await collectionObservationsManifest(f.db.pool,f.writer)).depreciationFileEvents,undefined);
    const financial=()=>withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT (SELECT count(*) FROM roof_ops.cash_record) AS cash,(SELECT count(*) FROM roof_ops.billing_record) AS billing,(SELECT count(*) FROM roof_ops.ar_shadow_journal) AS journal')).rows[0],true);
    const counts=await financial(),a=await f.statement(null,'54000','Statement no. 1'),b=await f.statement(a,null,'Revised statement omits recoverability');
    const detail=(await f.get(f.F)).json();assert.equal(detail.latestStatement.recoverableDepreciationCents,null);assert.equal(detail.canOpen,true);
    const page=(await f.get(f.F+'/sources?limit=1')).json();assert.equal(page.nextBeforeRevision,b.revision);assert.equal(page.items[0].sha256,b.sha256);
    const older=(await f.get(f.F+'/sources?limit=1&beforeRevision='+page.nextBeforeRevision)).json();assert.equal(older.items[0].sha256,a.sha256);assert.equal(older.nextBeforeRevision,null);
    assert.equal((await f.post(f.F,f.open(b))).statusCode,409);assert.equal((await f.get(f.F,'reader')).json().canOpen,false);
    assert.equal((await f.post(f.F,f.open(a),randomUUID(),'reader')).statusCode,403);assert.ok([403,404].includes((await f.get(f.F+'/sources','offsite')).statusCode));
    const key=randomUUID(),race=await Promise.all([f.post(f.F,f.open(a),key),f.post(f.F,f.open(a),key)]);assert.deepEqual(race.map(v=>v.statusCode).sort(),[200,201]);
    const event=race[0]!.json().event,opened=(await f.get(f.F)).json();assert.equal(event.id,event.fileId);assert.equal(opened.file.fileId,event.id);
    assert.equal(event.data.statement.sha256,a.sha256);assert.equal(event.data.recoverableMaximumCents,'54000');assert.equal(opened.file.openedBy,f.writer.subject);
    const c=await f.statement(b,'18300','Carrier revised downward'),original=(await f.get(f.F+'/statement','reader')).json();
    assert.equal(original.currentStatementRevision,c.revision);assert.deepEqual(original.statement,a);assert.equal(original.fileId,event.id);
    assert.equal((await f.post(f.F,f.open(c))).statusCode,409);assert.deepEqual((await f.post(f.F,f.open(a),key)).json().event,event);
    const report=(await f.get('/handoff')).json().report;assert.deepEqual(report.depreciationFile.file,opened.file);assert.equal(report.carrierStatement.sha256,c.sha256);
    assert.deepEqual(report.depreciationFile.events,[event]);assert.deepEqual((await f.get(f.F+'/history')).json().items,[event]);
    const manifest=await collectionObservationsManifest(f.db.pool,f.writer);assert.deepEqual(manifest.depreciationFileEvents?.map(r=>r.event),[event]);assert.deepEqual(await financial(),counts);
  }finally{await f.close();}
});
test('a carrier’s explicit zero recoverability is distinct from a blank ceiling and opening the selected edition is protected from stale pins and concurrent requests',async()=>{
  const f=await depreciationFixture();
  try{
    const missing=await f.statement(null,null,'Carrier stated RCV only');assert.equal((await f.get(f.F)).json().canOpen,false);
    assert.equal((await f.post(f.F,f.open(missing))).statusCode,409);
    const zero=await f.statement(missing,'0','No recoverable depreciation');assert.equal((await f.get(f.F)).json().canOpen,true);
    assert.equal((await f.post(f.F,{...f.open(zero),statementSha256:missing.sha256})).statusCode,409);
    assert.equal((await f.post(f.F,{...f.open(zero),statementRevision:300})).statusCode,409);
    assert.equal((await f.post(f.F,{...f.open(zero),recoverableMaximumCents:'1'})).statusCode,400);
    const calls=await Promise.all([f.post(f.F,f.open(zero)),f.post(f.F,f.open(zero))]);assert.deepEqual(calls.map(v=>v.statusCode).sort(),[201,409]);
    const root=calls.find(r=>r.statusCode===201)!.json().event,dto=(await f.get(f.F)).json();assert.equal(dto.file.recoverableMaximumCents,'0');
    assert.equal(dto.latestStatement.sha256,zero.sha256);assert.equal(dto.sha256,root.sha256);assert.equal(dto.canOpen,false);
    const pins=await withScope(f.db.pool,f.writer,async c=>(await c.query('SELECT statement_revision,statement_sha256 FROM roof_ops.claim_depreciation_event WHERE claim_id=$1',[f.claim.id])).rows,true);
    assert.deepEqual(pins,[{statement_revision:zero.revision,statement_sha256:zero.sha256}]);
  }finally{await f.close();}
});
