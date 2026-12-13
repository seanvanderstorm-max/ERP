import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateCommercialProgress} from '../src/lib/commercial-progress.mjs';

const line=(changes={})=>({key:'roof',description:'Roof work',scheduledCents:'10000000',previousWorkCents:'2000000',currentWorkCents:'500000',previousStoredCents:'1000000',newStoredCents:'200000',storedInstalledCents:'300000',previousRetainageCents:'300000',currentRetainageCents:'70000',storedMaterials:{eligibility:'declared_eligible',evidenceReference:'Declaration E-1'},...changes});
const packet=lines=>({contractReference:'Contract C-1',scheduleReference:'Schedule S-1',throughDate:'2026-11-30',lines});

test('stored-material transfer is not billed twice and retainage is a separate declaration',()=>{
 const out=calculateCommercialProgress(packet([line()]));
 assert.deepEqual(out.totals,{scheduledCents:'10000000',previousGrossCents:'3000000',currentGrossCents:'700000',cumulativeGrossCents:'3700000',completedWorkCents:'2800000',storedCents:'900000',remainingCents:'6300000',previousRetainageCents:'300000',currentRetainageCents:'70000',currentLessRetainageCents:'630000'});
 assert.equal(out.lines[0].currentWorkCents,'500000');assert.equal(out.lines[0].storedInstalledCents,'300000');assert.match(out.inputDefinitions.currentWorkCents,/excluding storedInstalledCents/);assert.match(out.inputDefinitions.currentWorkCents,/cannot be detected/);
 assert.equal(out.storedDeclarationsComplete,true);assert.equal(out.authority,'operator_declared_unverified');assert.equal(out.releaseEligibility,'not_evaluated');assert.equal(out.independentReviewRequired,true);assert.equal(out.financialEffect,'none');assert.equal(out.invoiceCreated,false);assert.equal(out.revenueRecognized,false);assert.equal(out.cashReceived,false);assert.equal(out.postingAuthorized,false);
});

test('disputed or unsupported stored materials block readiness without silently excluding declared amounts',()=>{
 const a=calculateCommercialProgress(packet([line({storedMaterials:{eligibility:'disputed',evidenceReference:null}})]));
 assert.equal(a.totals.currentGrossCents,'700000');assert.equal(a.storedDeclarationsComplete,false);
 assert.deepEqual(a.blockers.map(x=>x.code),['stored_material_eligibility_unresolved','stored_material_evidence_missing']);
 const b=calculateCommercialProgress(packet([line({storedMaterials:{eligibility:'declared_eligible',evidenceReference:null}})]));assert.deepEqual(b.blockers.map(x=>x.code),['stored_material_evidence_missing']);
 const zero=line({previousStoredCents:'0',newStoredCents:'0',storedInstalledCents:'0',storedMaterials:{eligibility:'none',evidenceReference:null}});assert.equal(calculateCommercialProgress(packet([zero])).storedDeclarationsComplete,true);
});

test('overbilling, excessive transfers and withholding fail closed',()=>{
 for(const changes of [{currentWorkCents:'9999999'},{storedInstalledCents:'1000001'},{previousRetainageCents:'3000001'},{currentRetainageCents:'700001'},{scheduledCents:'0'}])assert.throws(()=>calculateCommercialProgress(packet([line(changes)])));
 assert.throws(()=>calculateCommercialProgress(packet([line(),line()])));
 assert.throws(()=>calculateCommercialProgress({...packet([line()]),pendingChangeCents:'1'}));
});

test('whole-cent strings preserve precision beyond JavaScript safe integers',()=>{
 const large=line({scheduledCents:'999999999999999999',previousWorkCents:'9007199254740993',currentWorkCents:'7',previousStoredCents:'0',newStoredCents:'0',storedInstalledCents:'0',previousRetainageCents:'0',currentRetainageCents:'0',storedMaterials:{eligibility:'none',evidenceReference:null}});
 const out=calculateCommercialProgress(packet([large]));assert.equal(out.totals.cumulativeGrossCents,'9007199254741000');assert.equal(out.totals.remainingCents,'990992800745258999');
 for(const amount of ['01','-1','1.5','1e3','1000000000000000000',1])assert.throws(()=>calculateCommercialProgress(packet([line({currentWorkCents:amount})])));
});

test('rejects malformed declarations instead of assuming policy, dates or evidence',()=>{
 assert.throws(()=>calculateCommercialProgress({...packet([line()]),throughDate:'2026-02-30'}));
 assert.throws(()=>calculateCommercialProgress(packet([])));
 assert.throws(()=>calculateCommercialProgress(packet([line({storedMaterials:{eligibility:'approved',evidenceReference:'E'}})])));
 assert.throws(()=>calculateCommercialProgress(packet([line({storedMaterials:{eligibility:'declared_eligible',evidenceReference:' '}})])));
 const declaration=line();const snapshot=structuredClone(declaration);calculateCommercialProgress(packet([declaration]));assert.deepEqual(declaration,snapshot);
});

test('schedule identities hold across varied declared progress and multiple lines',()=>{
 for(let i=0;i<200;i++){
  const pw=(i*17)%300,ps=(i*11)%150,cw=(i*13)%150,ns=(i*7)%80,transfer=ps?i%(ps+1):0;
  const make=(key)=>line({key,scheduledCents:'1000',previousWorkCents:String(pw),currentWorkCents:String(cw),previousStoredCents:String(ps),newStoredCents:String(ns),storedInstalledCents:String(transfer),previousRetainageCents:'0',currentRetainageCents:'0',storedMaterials:{eligibility:ps+ns?'declared_eligible':'none',evidenceReference:ps+ns?'declared source':null}});
  const out=calculateCommercialProgress(packet([make('first'),make('second')]));
  for(const row of out.lines){
   assert.equal(BigInt(row.completedWorkCents)+BigInt(row.storedCents),BigInt(row.cumulativeGrossCents));
   assert.equal(BigInt(row.previousGrossCents)+BigInt(row.currentGrossCents),BigInt(row.cumulativeGrossCents));
   assert.equal(BigInt(row.cumulativeGrossCents)+BigInt(row.remainingCents),BigInt(row.scheduledCents));
  }
  assert.equal(BigInt(out.totals.cumulativeGrossCents),out.lines.reduce((n,row)=>n+BigInt(row.cumulativeGrossCents),0n));
 }
});
