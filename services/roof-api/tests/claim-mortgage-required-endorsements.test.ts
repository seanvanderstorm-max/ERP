import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {collectionObservationsManifest} from '../src/claim-collections/manifest.js';
import {mortgageCheckFixture} from './helpers/mortgage-case.js';

const version=(p:Record<string,any>)=>({expectedRevision:p.revision,expectedSha256:p.sha256});
test('lender instructions identify each required payee and retain the original source and withdrawal without closing any other requirement',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const open=(await f.post(f.C,f.command(f.check))).json().event;
    const item={action:'require_endorsement',...version(open),payeeName:'Texas Family Trust',payeeReference:null,instructionSource:'Lender letter 456, page 2',instructionDate:null};
    assert.equal((await f.get(f.C,'reader')).json().canManageEndorsements,false);
    assert.equal((await f.post(f.C,item,randomUUID(),'reader')).statusCode,403);
    for(const bad of [{instructionSource:''},{instructionDate:'2022-02-30'},{instructionDate:'9999-12-31'},{payeeReference:'\ninvalid'}])
      assert.equal((await f.post(f.C,{...item,...bad})).statusCode,400);
    const key=randomUUID(),race=await Promise.all([f.post(f.C,item,key),f.post(f.C,item,key)]);assert.deepEqual(race.map(r=>r.statusCode).sort(),[200,201]);
    const first=race[0]!.json().event;assert.equal(first.data.payeeId,first.id);assert.equal(first.data.instructionDate,null);
    assert.equal((await f.post(f.C,{...item,...version(first),payeeName:'TEXAS  FAMILY Trust',payeeReference:'invented'})).statusCode,409);
    const additional=await f.post(f.C,{...item,...version(first),payeeName:'Named borrower',payeeReference:'Borrower 1',instructionDate:'2001-01-01'});
    assert.equal(additional.statusCode,201,additional.body);const second=additional.json().event;
    const before=(await f.get(f.C)).json();assert.equal(before.endorsements.outstandingCount,2);assert.deepEqual(before.endorsements,before.case.endorsements);
    assert.deepEqual(before.endorsements.items.map((v:Record<string,any>)=>[v.payeeName,v.status,v.requirement.sha256,v.instructionSource]),
      [[item.payeeName,'outstanding',first.sha256,item.instructionSource],['Named borrower','outstanding',second.sha256,item.instructionSource]]);
    const correction={action:'withdraw_endorsement_requirement',...version(second),payeeId:first.id,reason:'Lender clarified the named trustee is required instead.',
      sourceReference:'Corrected lender letter 457',instructionDate:f.day};
    assert.equal((await f.post(f.C,{...correction,payeeId:randomUUID()})).statusCode,409);
    const results=await Promise.all([f.post(f.C,correction),f.post(f.C,correction)]);assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409]);
    const removed=results.find(r=>r.statusCode===201)!.json().event,final=(await f.get(f.C)).json(),[trust,borrower]=final.endorsements.items;
    assert.equal(final.endorsements.outstandingCount,1);assert.equal(trust.status,'withdrawn');assert.equal(trust.withdrawal.event.sha256,removed.sha256);
    assert.equal(trust.withdrawal.sourceReference,correction.sourceReference);assert.equal(trust.instructionSource,item.instructionSource);assert.equal(borrower.status,'outstanding');
    assert.deepEqual((await f.post(f.C,item,key)).json().event,first);
    assert.deepEqual((await f.get(f.C+'/history')).json().items,[removed,second,first,open]);
    assert.deepEqual((await collectionObservationsManifest(f.db.pool,f.writer)).mortgageCaseEvents?.map(v=>v.event),[open,first,second,removed]);
    assert.deepEqual((await f.get('/handoff')).json().report.mortgageCases[0].case.endorsements,final.endorsements);
  }finally{await f.close();}
});
test('two people with identical printed names can be distinguished by the source and later instructions remain recordable after a balance release',async()=>{
  const f=await mortgageCheckFixture();
  try{
    const initial={action:'require_endorsement',expectedRevision:0,expectedSha256:null,payeeName:'Alex Lee',payeeReference:'Borrower A',
      instructionSource:'Signed lender direction',instructionDate:f.day};
    assert.equal((await f.post(f.C,initial)).statusCode,409);
    const opened=(await f.post(f.C,f.command(f.check))).json().event,first=await f.post(f.C,{...initial,...version(opened)});assert.equal(first.statusCode,201,first.body);
    const a=first.json().event;
    assert.equal((await f.post(f.C,{...initial,...version(a),payeeReference:null})).statusCode,409);
    assert.equal((await f.post(f.C,{...initial,...version(a),payeeReference:' BORROWER  A '})).statusCode,409);
    const paid=await f.release(f.check,'LENDER-WIRE',f.register.faceCents);assert.equal(paid.statusCode,201,paid.body);
    const b=await f.post(f.C,{...initial,...version(a),payeeReference:'Borrower B'});assert.equal(b.statusCode,201,b.body);
    const view=(await f.get(f.C)).json();assert.equal(view.currentCheck.remainingCents,'0');assert.equal(view.canOpen,false);assert.equal(view.canManageEndorsements,true);
    assert.equal(view.endorsements.outstandingCount,2);assert.notEqual(a.id,b.json().event.id);
    assert.deepEqual(view.endorsements.items.map((r:Record<string,any>)=>r.payeeReference),['Borrower A','Borrower B']);
  }finally{await f.close();}
});
