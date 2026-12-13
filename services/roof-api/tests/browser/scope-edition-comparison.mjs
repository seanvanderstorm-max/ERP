import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {enterScopeSource,reopenSavedClaim,saveScopeSource} from './scope-source-entry.mjs';

const button=(root,name)=>root.getByRole('button',{name,exact:true});
async function compare(page,region,path,from,to){
  const [r]=await Promise.all([
    page.waitForResponse(response=>{
      const url=new URL(response.url());
      return response.request().method()==='GET'&&url.pathname===path+'/compare-revisions'&&
        url.searchParams.get('fromRevision')===String(from)&&url.searchParams.get('toRevision')===String(to);
    }),
    button(region,'Compare selected revisions').click()
  ]);
  assert.equal(r.status(),200,await r.text());return r.json();
}
export async function verifyEditionComparison(page,{claim}){
  const original=await enterScopeSource(page,'carrier','Initial roof worksheet',[
    {code:'RF',amount:'100.00',quantity:'20',unit:'SQ',sourceLocator:'Page 2 / RF'},
    {code:'OLD',amount:'5.00'},{code:'COMMON',amount:'1.25'}
  ]);
  const carrier=page.getByRole('region',{name:'Carrier estimate',exact:true});
  await button(carrier,'Revise carrier estimate').click();
  await carrier.getByLabel('Carrier estimate reference',{exact:true}).fill('Intermediate worksheet');
  await carrier.getByLabel('Quantity 1',{exact:true}).fill('19');
  await saveScopeSource(page,'carrier');
  await button(carrier,'Revise carrier estimate').click();
  await carrier.getByLabel('Carrier estimate reference',{exact:true}).fill('Revised field worksheet');
  await carrier.getByLabel('Quantity 1',{exact:true}).fill('22');
  await button(carrier,'Remove estimate line 2').click();await button(carrier,'Add estimate line').click();
  const row=carrier.getByRole('group',{name:'Estimate line 3',exact:true});
  await row.getByLabel('Line code',{exact:true}).fill('NEW');
  await row.getByLabel('Line description',{exact:true}).fill('Revised signed detail');await row.getByLabel('Line amount (USD)',{exact:true}).fill('7.00');
  const third=await saveScopeSource(page,'carrier');
  assert.equal(original.subtotalCents,'10625');assert.equal(third.subtotalCents,'10825');
  const path='/v1/claims/'+claim.id+'/carrier-estimate',origin=new URL(page.url()).origin;
  const {csrfToken}=await (await page.request.get(origin+'/auth/session')).json();
  let prior=third,target;
  for(let revision=4;revision<=28;revision++){
    const response=await page.request.post(origin+path,{headers:{origin,'x-csrf-token':csrfToken,'idempotency-key':randomUUID()},data:{
      expectedRevision:prior.revision,expectedSha256:prior.sha256,claimSha256:prior.claimSha256,sourceReference:'Archived source edition '+revision,
      estimateDate:prior.estimateDate,lines:prior.lines
    }});
    assert.equal(response.status(),201,await response.text());prior=(await response.json()).event;
    if(revision===27)target=prior;
  }
  await reopenSavedClaim(page);await button(carrier,'Open carrier estimate').click();
  await button(carrier,'Compare source editions').click();
  const region=carrier.getByRole('region',{name:'Source edition comparison',exact:true});
  await button(region,'Browse source revisions').click();
  await button(region,'Use revision 27 as later').click();
  assert.equal(await button(region,'Use revision 1 as earlier').count(),0);
  await button(region,'Load more source revisions').click();await button(region,'Use revision 1 as earlier').click();
  assert.equal(await region.getByLabel('Earlier revision',{exact:true}).inputValue(),'1');
  assert.equal(await region.getByLabel('Later revision',{exact:true}).inputValue(),'27');
  const result=await compare(page,region,path,1,27);
  assert.equal(result.from.sha256,original.sha256);assert.equal(result.to.sha256,target.sha256);assert.equal(result.financialEffect,'none');
  assert.equal(result.fromSubtotalCents,'10625');assert.equal(result.toSubtotalCents,'10825');assert.equal(result.differenceCents,'200');
  const entries=new Map(result.lines.map(l=>[l.key,l]));
  assert.equal(entries.get('RF').status,'changed');assert.equal(entries.get('RF').before.quantity,'20');assert.equal(entries.get('RF').after.quantity,'22');
  assert.ok(entries.get('RF').changedFields.includes('quantity'));
  for(const [code,status] of [['RF','Changed'],['OLD','Removed'],['NEW','Added'],['COMMON','Unchanged']]){
    const card=region.getByRole('article',{name:'Edition line '+code,exact:true});await card.getByText(status,{exact:true}).waitFor();
    if(['NEW','OLD'].includes(code))await card.getByText('No source line',{exact:true}).first().waitFor();
  }
  await region.getByLabel('Later revision',{exact:true}).fill('3');
  assert.equal((await compare(page,region,path,1,3)).to.sha256,third.sha256);
  const firstBid=await enterScopeSource(page,'contractor','Original bid',[{code:'RF',amount:'50.00'}]);
  const contractor=page.getByRole('region',{name:'Contractor scope',exact:true});await button(contractor,'Revise contractor scope').click();
  await contractor.getByLabel('Contractor scope reference',{exact:true}).fill('Second bid');
  await contractor.getByRole('group',{name:'Scope line 1',exact:true}).getByLabel('Line amount (USD)',{exact:true}).fill('49.99');
  const lastBid=await saveScopeSource(page,'contractor');
  await button(contractor,'Compare source editions').click();
  const bid=contractor.getByRole('region',{name:'Source edition comparison',exact:true});
  await bid.getByLabel('Earlier revision',{exact:true}).fill('1');await bid.getByLabel('Later revision',{exact:true}).fill('2');
  const priced=await compare(page,bid,'/v1/claims/'+claim.id+'/contractor-scope',1,2);
  assert.equal(priced.from.sha256,firstBid.sha256);assert.equal(priced.to.sha256,lastBid.sha256);assert.equal(priced.differenceCents,'-1');
  await bid.getByRole('article',{name:'Edition line RF',exact:true}).getByText('Changed',{exact:true}).waitFor();
  console.log('P7HR signed-in Chromium selected nonadjacent versions across 28 source editions, inspected added, removed, changed and unchanged lines with original values, and verified independent carrier and contractor subtotals and source hashes.');
}
