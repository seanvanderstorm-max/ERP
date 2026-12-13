import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {createRecord} from '../src/commands/receipt.js';
import {uploadDocument} from '../src/documents/service.js';
import {createApp} from '../src/http/app.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

const head=(p:Record<string,any>)=>({expectedRevision:p.revision,expectedSha256:p.sha256});
async function payees(){
  const f=await mortgageCheckFixture();
  try{
    const opened=(await f.post(f.C,f.command(f.check))).json().event;
    const cmd={action:'require_endorsement',...head(opened),payeeName:'Named homeowner',payeeReference:null,instructionSource:'Written lender direction L-5',instructionDate:null};
    const one=await f.post(f.C,cmd);assert.equal(one.statusCode,201,one.body);const first=one.json().event;
    const two=await f.post(f.C,{...cmd,...head(first),payeeName:'Trustee Services LLC'});assert.equal(two.statusCode,201,two.body);const second=two.json().event;
    const observation={action:'record_endorsement',...head(second),payeeId:second.id,requirementSha256:second.sha256,signerName:'Paula Smith',
      signerCapacity:'Signing officer for the named payee',endorsementDate:f.day,evidence:{kind:'external_reference',reference:'Bank image vault E51',sha256:null}};
    return {...f,opened,first,second,observation};
  }catch(e){await f.close();throw e;}
}
test('dated evidence identifies exactly one required payee, distinguishes its signer, and lets a corrected observation reopen only that person',async()=>{
  const f=await payees();
  try{
    const cmd=f.observation;for(const bad of [{signerCapacity:null},{endorsementDate:'1990-01-01'},{endorsementDate:'9998-01-01'},{evidence:{...cmd.evidence,reference:' '}},
      {evidence:{...cmd.evidence,sha256:'wrong'}}])assert.equal((await f.post(f.C,{...cmd,...bad})).statusCode,400);
    assert.equal((await f.post(f.C,{...cmd,requirementSha256:f.first.sha256})).statusCode,409);
    const key=randomUUID(),race=await Promise.all([f.post(f.C,cmd,key),f.post(f.C,cmd,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);const observed=race[0]!.json().event;
    const evidence=(await f.get(f.C)).json().endorsements;assert.equal(evidence.outstandingCount,1);assert.equal(evidence.items[0].status,'outstanding');assert.equal(evidence.items[0].endorsement,undefined);
    assert.equal(evidence.items[1].status,'endorsed');assert.equal(evidence.items[1].endorsement.signerCapacity,cmd.signerCapacity);assert.equal(evidence.items[1].endorsement.evidence.sha256,null);
    assert.deepEqual(evidence.items[1].endorsement.event,{id:observed.id,revision:observed.revision,sha256:observed.sha256});
    assert.equal((await f.post(f.C,{...cmd,...head(observed)})).statusCode,409);
    const retract={action:'retract_endorsement',...head(observed),payeeId:f.second.id,endorsementSha256:observed.sha256,reason:'The lender identified a void image.',
      sourceReference:'Lender correction E52'};
    assert.equal((await f.post(f.C,{...retract,payeeId:f.first.id})).statusCode,409);
    const deleted=await f.post(f.C,retract);assert.equal(deleted.statusCode,201,deleted.body);const change=deleted.json().event;
    const corrected=(await f.get(f.C)).json();assert.equal(corrected.endorsements.outstandingCount,2);assert.equal(corrected.endorsements.items[1].endorsement,null);
    assert.equal(corrected.endorsements.items[1].lastRetraction.endorsementSha256,observed.sha256);assert.deepEqual((await f.post(f.C,cmd,key)).json().event,observed);
    const personal=await f.post(f.C,{...cmd,...head(change),payeeId:f.first.id,requirementSha256:f.first.sha256,signerName:'NAMED HOMEOWNER',signerCapacity:null});
    assert.equal(personal.statusCode,201,personal.body);const state=(await f.get(f.C)).json();assert.equal(state.endorsements.outstandingCount,1);
    assert.equal(state.endorsements.items[0].status,'endorsed');assert.equal(state.endorsements.items[1].status,'outstanding');
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.endorsements,state.endorsements);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.map(e=>e.event.id),
      [f.opened.id,f.first.id,f.second.id,observed.id,change.id,personal.json().event.id]);
  }finally{await f.close();}
});
test('a private endorsed check copy pins an actual clean same-job version and requires its staff document grant',async()=>{
  const f=await payees();
  const limited=createApp({pool:f.db.pool,authenticate:async()=>({...f.writer,grants:f.writer.grants.filter(g=>g!=='documents:read')})});
  try{
    const other=(await createRecord(f.db.pool,f.writer,{kind:'jobs',key:randomUUID(),payload:{customerId:f.job.customerId,propertyId:f.job.propertyId,branchId:f.job.branchId,
      number:'OTHER-ENDORSEMENT',name:'Other roof on same property'}})).result.record;
    const upload=async(jobId:string)=>{const up=(await uploadDocument(f.db.pool,f.writer,{jobId,key:randomUUID(),filename:'endorsed-check.pdf',mediaType:'application/pdf',
      bytes:Buffer.from('%PDF-1.4\nSynthetic endorsement\n%%EOF\n')},{scanner:{name:'clean-fixture',scan:async()=>'clean' as const}})).result;
      return {kind:'job_document',documentId:up.document.id,versionId:up.version.id,sha256:up.version.sha256};};
    const wrong=await upload(String(other.id)),right=await upload(f.job.id);
    assert.equal((await f.post(f.C,{...f.observation,evidence:wrong})).statusCode,409);
    assert.equal((await f.post(f.C,{...f.observation,evidence:{...right,sha256:'a'.repeat(64)}})).statusCode,409);
    const cmd={...f.observation,evidence:right};assert.equal((await limited.inject({url:f.url+f.C,method:'POST',headers:{authorization:'user','idempotency-key':randomUUID()},payload:cmd})).statusCode,403);
    const saved=await f.post(f.C,cmd);assert.equal(saved.statusCode,201,saved.body);const item=(await f.get(f.C,'reader')).json().endorsements.items[1];
    assert.deepEqual(item.endorsement.evidence,right);assert.equal(item.endorsement.event.sha256,saved.json().event.sha256);
    assert.deepEqual((await f.get(f.C+'/history')).json().items[0].data.evidence,right);
  }finally{await limited.close();await f.close();}
});
