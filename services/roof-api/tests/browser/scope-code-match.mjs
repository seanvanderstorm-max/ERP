import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
async function resultOn(page,path,method,act){
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()===method&&new URL(r.url()).pathname===path),act()]);
  assert.equal(response.status(),method==='GET'?200:201,await response.text());
  return response.json();
}
export async function openReviewedMatches(page,claimId){
  const {panel}=await openScopeComparison(page),path='/v1/claims/'+claimId+'/scope-matches';
  const snapshot=await resultOn(page,path,'GET',()=>button(panel,'Review scope code matches').click());
  const region=page.getByRole('region',{name:'Reviewed scope code matches',exact:true});
  await region.waitFor();
  return {snapshot,region,path};
}
const location='East elevation';
const located=(code,amount)=>({code,amount,prepare:async(group,n)=>group.getByLabel('Roof location '+n,{exact:true}).fill(location)});
export async function verifyReviewedCodeMatch(page,{claim}){
  const common={code:'COMMON',amount:'5.00'};
  const left=await enterScopeSource(page,'carrier','Carrier ridge worksheet',[located('C-RIDGE','100.00'),common]);
  const right=await enterScopeSource(page,'contractor','Contractor assembly',[located('B-CAP','112.00'),{code:'B-ALT',amount:'85.00'},common]);
  let {region,path,snapshot}=await openReviewedMatches(page,claim.id);
  assert.deepEqual(snapshot.matches,[]);
  const candidate=(records,code)=>records.find(item=>item.line.code===code)?.key;
  const carrierKey=candidate(snapshot.carrierCandidates,'C-RIDGE'),contractorKey=candidate(snapshot.contractorCandidates,'B-CAP');
  assert.ok(carrierKey&&contractorKey);
  assert.ok(!candidate(snapshot.carrierCandidates,'COMMON')&&!candidate(snapshot.contractorCandidates,'COMMON'));
  const choose=async(carrierKey,contractorKey,basis)=>{
    await region.getByRole('combobox',{name:'Carrier unmatched line',exact:true}).selectOption(carrierKey);
    await region.getByRole('combobox',{name:'Contractor unmatched line',exact:true}).selectOption(contractorKey);
    await region.getByLabel('Match basis',{exact:true}).fill(basis);
    return resultOn(page,path,'POST',()=>button(region,'Record reviewed code match').click());
  };
  const originalBasis='Both sources identify the east ridge cap on drawing D2.';
  await choose(carrierKey,contractorKey,originalBasis);
  const audit=async(suffix='')=>{
    const response=await page.request.get(new URL(path+suffix,page.url()).href);
    assert.equal(response.status(),200,await response.text());return response.json();
  };
  const active=(await audit()).matches.find(m=>m.basis===originalBasis);
  assert.ok(active);assert.equal(active.status,'active');assert.equal(active.differenceCents,'1200');
  assert.equal(active.carrierSource.sha256,left.sha256);assert.equal(active.contractorSource.sha256,right.sha256);
  assert.deepEqual([active.carrier.line.code,active.contractor.line.code],['C-RIDGE','B-CAP']);
  const named=()=>region.getByRole('article',{name:/Reviewed match C-RIDGE.*B-CAP/i});
  await named().getByText('Active',{exact:true}).waitFor();
  const activeText=await named().innerText();
  for(const phrase of [originalBasis,location,'+$12.00'])assert.ok(activeText.includes(phrase),activeText);
  assert.ok(active.reviewedBy);
  const editor=page.getByRole('region',{name:'Contractor scope',exact:true});
  await button(editor,'Revise contractor scope').click();
  await editor.getByLabel('Contractor scope reference',{exact:true}).fill('Updated contractor assembly');
  const group=editor.getByRole('group',{name:'Scope line 1',exact:true});
  await group.getByLabel('Line amount (USD)',{exact:true}).fill('114.00');
  const current=await saveScopeSource(page,'contractor');
  assert.equal(current.revision,2);assert.equal(current.subtotalCents,'20400');
  await reopenSavedClaim(page);
  ({region,snapshot}=await openReviewedMatches(page,claim.id));
  assert.ok(snapshot.matches.every(m=>m.id!==active.id));
  const prior=await resultOn(page,path+'/history','GET',()=>button(region,'View match history').click());
  const stale=prior.items.find(m=>m.id===active.id);
  assert.equal(stale.status,'stale');assert.equal(stale.contractorSource.sha256,right.sha256);assert.equal(stale.differenceCents,'1200');
  await named().getByText('Superseded',{exact:true}).waitFor();
  await button(named(),'Withdraw match').click();
  const reason='New bid edition identifies a different cap assembly.';
  await region.getByLabel('Withdrawal reason',{exact:true}).fill(reason);
  await resultOn(page,path,'POST',()=>button(region,'Confirm withdrawal').click());
  await named().getByText('Withdrawn',{exact:true}).waitFor();
  assert.ok((await named().innerText()).includes(reason));
  const repeat=await audit(),withdrawn=(await audit('/history')).items.find(m=>m.id===active.id);
  assert.equal(withdrawn.status,'withdrawn');assert.equal(withdrawn.withdrawal.basis,reason);
  const alternate=candidate(repeat.contractorCandidates,'B-ALT');
  assert.ok(alternate);
  await choose(carrierKey,alternate,'Reviewed alternate on the current updated contractor assembly.');
  const rematched=await audit();
  assert.equal(rematched.matches.filter(m=>m.status==='active').length,1);
  const next=rematched.matches.find(m=>m.status==='active');
  assert.equal(next.differenceCents,'-1500');assert.equal(next.contractorSource.sha256,current.sha256);
  assert.equal((await audit('/history')).items.find(m=>m.id===active.id).withdrawal.basis,reason);
  console.log('P7HL signed-in Chromium recorded a reviewed cross-code match on pinned sources, checked original location and signed difference, withdrew a superseded decision after reloading, and selected a different current counterpart while preserving history.');
}
