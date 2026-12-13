import test from 'node:test';
import assert from 'node:assert/strict';
import {createCommercialDeclaration,continueCommercialDeclaration,verifyCommercialDeclaration,verifyCommercialDeclarationChain} from '../src/lib/commercial-progress-chain.mjs';

const declaration=()=>({contractReference:'C-1',scheduleReference:'S-1',throughDate:'2026-10-31',lines:[{key:'roof',description:'Roof work',scheduledCents:'10000000',previousWorkCents:'2000000',currentWorkCents:'500000',previousStoredCents:'1000000',newStoredCents:'200000',storedInstalledCents:'300000',previousRetainageCents:'300000',currentRetainageCents:'70000',storedMaterials:{eligibility:'declared_eligible',evidenceReference:'E-1'}}]});
const next=()=>({throughDate:'2026-11-30',lines:[{key:'roof',currentWorkCents:'400000',newStoredCents:'100000',storedInstalledCents:'300000',currentRetainageCents:'50000',storedMaterials:{eligibility:'declared_eligible',evidenceReference:'E-2'}}]});

test('derive prior progress and retainage through successive declaration snapshots',async()=>{
 const original=declaration(),saved=structuredClone(original),first=await createCommercialDeclaration(original);assert.deepEqual(original,saved);
 const second=await continueCommercialDeclaration(first,next());const verified=await verifyCommercialDeclaration(second);
 assert.equal(second.sequence,2);assert.equal(second.previousDigest,first.sha256);assert.equal(verified.input.lines[0].previousWorkCents,'2800000');
 assert.equal(verified.input.lines[0].previousStoredCents,'900000');assert.equal(verified.input.lines[0].previousRetainageCents,'370000');
 assert.equal(verified.preview.totals.currentGrossCents,'500000');assert.equal(verified.preview.totals.cumulativeGrossCents,'4200000');assert.equal(verified.preview.totals.completedWorkCents,'3500000');assert.equal(verified.preview.totals.storedCents,'700000');
 assert.equal(verified.authority,'operator_declared_unverified');assert.equal(verified.integrity,'unkeyed_digest_not_authenticated');assert.equal(verified.postingAuthorized,false);
 const chain=await verifyCommercialDeclarationChain([first,second]);assert.equal(chain.snapshots,2);assert.equal(chain.completeness,'not_verified');
});

test('reject tampering, malformed or incomplete continuity and unexpected inputs',async()=>{
 const first=await createCommercialDeclaration(declaration());
 await assert.rejects(verifyCommercialDeclaration({...first,input:{...first.input,contractReference:'changed'}}));
 await assert.rejects(verifyCommercialDeclaration({...first,sha256:'0'.repeat(64)}));
 await assert.rejects(verifyCommercialDeclaration({...first,extra:'unexpected'}));
 await assert.rejects(continueCommercialDeclaration(first,{...next(),throughDate:'2026-10-31'}));
 await assert.rejects(continueCommercialDeclaration(first,{...next(),lines:[]}));
 await assert.rejects(continueCommercialDeclaration(first,{...next(),lines:[{...next().lines[0],key:'other'}]}));
 await assert.rejects(continueCommercialDeclaration(first,{...next(),lines:[{...next().lines[0],previousWorkCents:'0'}]}));
 await assert.rejects(continueCommercialDeclaration(first,{...next(),lines:[{...next().lines[0],storedInstalledCents:'900001'}]}));
});

test('unkeyed digest is deterministic across property order and is not a proof of approval',async()=>{
 const one=declaration(),other={lines:structuredClone(one.lines),throughDate:one.throughDate,scheduleReference:one.scheduleReference,contractReference:one.contractReference};
 const first=await createCommercialDeclaration(one),same=await createCommercialDeclaration(other);assert.equal(first.sha256,same.sha256);
 assert.equal(first.reviewStatus,'not_evaluated');assert.equal(first.completeness,'not_verified');assert.equal(first.integrity,'unkeyed_digest_not_authenticated');assert.equal(first.postingAuthorized,false);
 const check=await verifyCommercialDeclaration(first);assert.equal(check.preview.independentReviewRequired,true);assert.equal(check.preview.releaseEligibility,'not_evaluated');
});

test('chain verification rejects a detached snapshot and a rehashed break in carried values',async()=>{
 const first=await createCommercialDeclaration(declaration()),second=await continueCommercialDeclaration(first,next());
 await assert.rejects(verifyCommercialDeclarationChain([second]));
 const forged=structuredClone(second);forged.input.lines[0].previousWorkCents='1';
 // A checksum is public; demonstrate that a recomputed checksum alone is not
 // enough to hide a break in the previous declaration's carried work amount.
 const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
 const {sha256,...payload}=forged;
 forged.sha256=[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(payload))))].map(n=>n.toString(16).padStart(2,'0')).join('');
 assert.equal((await verifyCommercialDeclaration(forged)).sequence,2);
 await assert.rejects(verifyCommercialDeclarationChain([first,forged]));
});

test('unresolved stored-material declarations cannot disappear when rolling forward',async()=>{
 const first=declaration();first.lines[0].storedMaterials={eligibility:'disputed',evidenceReference:null};
 const saved=await createCommercialDeclaration(first);assert.equal((await verifyCommercialDeclaration(saved)).preview.blockers.length,2);
 await assert.rejects(continueCommercialDeclaration(saved,next()));
});

test('concurrent caller edits cannot alter an in-flight verification or carry-forward',async()=>{
 const first=await createCommercialDeclaration(declaration()),change=next();
 const checking=verifyCommercialDeclaration(first),nextPromise=continueCommercialDeclaration(first,change);
 first.sequence=99;change.lines[0].currentWorkCents='9999999';
 assert.equal((await checking).sequence,1);
 const second=await nextPromise;assert.equal(second.input.lines[0].currentWorkCents,'400000');
});

test('reject duplicate or reordered schedule lines in supplied declarations',async()=>{
 const source=declaration();source.lines.push({...source.lines[0],key:'other'});
 const first=await createCommercialDeclaration(source),change=next();change.lines.push({...change.lines[0],key:'roof'});
 await assert.rejects(continueCommercialDeclaration(first,change));
 const good=next();good.lines.push({...good.lines[0],key:'other'});
 const second=await continueCommercialDeclaration(first,good);second.input.lines.reverse();
 await assert.rejects(verifyCommercialDeclarationChain([first,second]));
});

test('replayed prior declarations may form forks, which a linear chain rejects',async()=>{
 const first=await createCommercialDeclaration(declaration()),left=await continueCommercialDeclaration(first,next()),
   right=await continueCommercialDeclaration(first,{...next(),lines:[{...next().lines[0],currentWorkCents:'300000'}]});
 assert.notEqual(left.sha256,right.sha256);
 assert.equal((await verifyCommercialDeclarationChain([first,left])).snapshots,2);
 assert.equal((await verifyCommercialDeclarationChain([first,right])).snapshots,2);
 await assert.rejects(verifyCommercialDeclarationChain([first,left,right]));
});

test('multi-period declaration continuity conserves work and previously stored amounts',async()=>{
 for(let n=1;n<=30;n++){
  const initial=declaration(),line=initial.lines[0];
  line.previousWorkCents=String(n*1000);line.currentWorkCents=String(n*100);line.previousStoredCents=String(n*500);line.newStoredCents=String(n*50);line.storedInstalledCents=String(n*200);line.previousRetainageCents='0';line.currentRetainageCents='0';
  const chain=[await createCommercialDeclaration(initial)];
  for(const [i,date] of ['2026-11-30','2026-12-31','2027-01-31'].entries()){
   const change={throughDate:date,lines:[{key:'roof',currentWorkCents:String(n*10),newStoredCents:String(n*2),storedInstalledCents:String(n*20),currentRetainageCents:'0',storedMaterials:{eligibility:'declared_eligible',evidenceReference:'test-'+i}}]};
   chain.push(await continueCommercialDeclaration(chain.at(-1),change));
  }
  const result=await verifyCommercialDeclarationChain(chain),totals=result.latest.preview.totals;
  assert.equal(BigInt(totals.completedWorkCents)+BigInt(totals.storedCents),BigInt(totals.cumulativeGrossCents));
  assert.equal(BigInt(totals.remainingCents)+BigInt(totals.cumulativeGrossCents),BigInt(totals.scheduledCents));
 }
});
