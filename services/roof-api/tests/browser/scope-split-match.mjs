import assert from 'node:assert/strict';
import {enterScopeSource,openScopeComparison,reopenSavedClaim} from './scope-source-entry.mjs';

const button=(panel,name)=>panel.getByRole('button',{name,exact:true});
async function responseOn(page,path,method,action){
  const [r]=await Promise.all([page.waitForResponse(r=>r.request().method()===method&&new URL(r.url()).pathname===path),action()]);
  assert.equal(r.status(),method==='GET'?200:201,await r.text());return r.json();
}
export async function verifySplitMatches(page,{claim}){
  await enterScopeSource(page,'carrier','Carrier combined item',[{code:'C-ALL',amount:'100.00'}]);
  await enterScopeSource(page,'contractor','Itemised bid',[{code:'B-ONE',amount:'70.00'},{code:'B-TWO',amount:'50.00'}]);
  const base='/v1/claims/'+claim.id+'/scope-matches',path=base+'/splits';
  const audit=async(suffix='')=>{
    const r=await page.request.get(new URL(path+suffix,page.url()).href);assert.equal(r.status(),200,await r.text());return r.json();
  };
  const view=async()=>{
    await openScopeComparison(page);
    const panel=page.getByRole('region',{name:'Split scope matches',exact:true});
    await responseOn(page,path,'GET',()=>button(panel,'Review split matches').click());
    return panel;
  };
  let panel=await view();
  const capacity=(report,side,code)=>report[side+'Candidates'].find(row=>row.key===code);
  const check=async(left,first,second)=>{
    const report=await audit();
    for(const [side,key,remaining,face] of [['carrier','C-ALL',left,10000],['contractor','B-ONE',first,7000],['contractor','B-TWO',second,5000]]){
      const row=capacity(report,side,key);
      assert.ok(row,key);assert.equal(row.remainingCents,String(remaining));assert.equal(row.usedCents,String(face-remaining));
    }
    return report;
  };
  const prepare=async(c1,c2,b1,b2,basis)=>{
    await panel.getByRole('combobox',{name:'Split carrier line',exact:true}).selectOption('C-ALL');
    for(const [n,code,carrier,contractor] of [[1,'B-ONE',c1,b1],[2,'B-TWO',c2,b2]]){
      if(n===2&&!await panel.getByRole('combobox',{name:'Split contractor line 2',exact:true}).count())await button(panel,'Add allocation').click();
      await panel.getByRole('combobox',{name:'Split contractor line '+n,exact:true}).selectOption(code);
      await panel.getByLabel('Carrier portion '+n,{exact:true}).fill(carrier);
      await panel.getByLabel('Contractor portion '+n,{exact:true}).fill(contractor);
    }
    await panel.getByLabel('Split basis',{exact:true}).fill(basis);
  };
  await check(10000,7000,5000);
  const basis='Review separates roof material and install quantities on worksheet A.';
  await prepare('40.00','20.00','40.00','30.00',basis);
  await responseOn(page,base,'POST',()=>button(panel,'Record split match').click());
  let report=await check(4000,3000,2000);
  assert.equal(report.splits.length,1);
  const split=report.splits[0];
  assert.equal(split.carrierTotalCents,'6000');assert.equal(split.contractorTotalCents,'7000');assert.equal(split.differenceCents,'1000');
  assert.deepEqual(split.allocations.map(a=>[a.contractor.key,a.carrierCents,a.contractorCents]).sort(),
    [['B-ONE','4000','4000'],['B-TWO','2000','3000']]);
  const article=()=>panel.getByRole('article').filter({hasText:basis});
  await article().waitFor();
  const display=await article().innerText();
  for(const word of ['C-ALL','B-ONE','B-TWO','+$10.00'])assert.ok(display.includes(word),display);
  const revision=report.revision;
  await prepare('25.00','16.00','2.00','3.00','Attempt above the remaining carrier portion');
  const submit=button(panel,'Record split match');
  await panel.getByText(/Carrier portions exceed the remaining \$40\.00/).waitFor();
  assert.equal(await submit.isEnabled(),false);
  assert.equal((await check(4000,3000,2000)).revision,revision);
  const whole=await page.request.get(new URL(base,page.url()).href);assert.equal(whole.status(),200);
  assert.ok((await whole.json()).carrierCandidates.every(x=>x.key!=='C-ALL'));
  await reopenSavedClaim(page);panel=await view();
  await button(article(),'Withdraw split').click();
  const reason='Controller returned this allocation for a new split.';
  await panel.getByLabel('Split withdrawal reason',{exact:true}).fill(reason);
  await responseOn(page,base,'POST',()=>button(panel,'Confirm split withdrawal').click());
  report=await check(10000,7000,5000);assert.equal(report.splits.length,0);
  const history=await audit('/history'),old=history.items.find(item=>item.id===split.id);
  assert.equal(old.status,'withdrawn');assert.equal(old.withdrawal.basis,reason);assert.equal(old.differenceCents,'1000');
  await article().getByText('Withdrawn',{exact:true}).waitFor();
  assert.ok((await article().innerText()).includes(reason));
  console.log('P7HM signed-in Chromium split one carrier line across two contractor lines, verified separate remaining balances, blocked reuse above the remaining portion, and restored each balance once after a documented withdrawal.');
}
