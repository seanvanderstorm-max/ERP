import assert from 'node:assert/strict';
import {afterToday} from './collection-promise-fixture.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';
import {readOnClick} from './wip-bridge-fixture.mjs';

const label=(root,name)=>root.getByLabel(name,{exact:true});
const register=page=>page.getByRole('table',{name:'Stock count register',exact:true});
const detail=page=>page.getByRole('region',{name:'Stock count detail',exact:true});

async function openStockCounts(page){
  await button(page.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
  await button(page.getByLabel('Job work queues',{exact:true}),'Physical stock counts').click();
  await page.getByRole('heading',{name:'Inventory & stock counts',level:1,exact:true}).waitFor();
  try{await page.getByRole('heading',{name:'Count register',exact:true}).waitFor();}
  catch(error){throw new Error('Physical stock count screen failed to load. '+await page.locator('main').innerText(),{cause:error});}
}

async function returnToRegister(page){
  await page.goto(new URL('/workspace',page.url()).href);
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname.endsWith('/stock-counts')),
    openStockCounts(page)
  ]);
  assert.equal(response.status(),200,await response.text());return response.json();
}

function checkQuantities(event,usableAmount){
  const usable=Number(usableAmount);
  assert.deepEqual(event.quantities,{physical:String(usable+7),companyOwned:String(usable+2),usable:usableAmount,damaged:'2',quarantined:'0',thirdParty:'5'});
  assert.equal(event.financialEffect,'none');
}

async function displayedTotals(root,description,values){
  const totals=label(root,description);
  await totals.waitFor();
  assert.deepEqual((await totals.locator('dd').allTextContents()).map(s=>s.trim()),values.map(n=>n+' bundle'));
}

async function verifyRecountThreshold(page,branch,{sku,stockId,cutoff,threshold,expectedChange}){
  const toggle=button(page,'Recount queue');
  const queue=page.getByRole('region',{name:'Recount queue',exact:true});
  if(!await queue.isVisible())await toggle.click();
  await label(queue,'Counted unit').fill('bundle');
  await queue.getByRole('combobox',{name:/^Quantity to compare/}).selectOption('usable');
  await label(queue,'Minimum absolute change').fill(threshold);
  const target='/v1/branches/'+branch+'/stock-recounts/queue';
  const [response]=await Promise.all([
    page.waitForResponse(r=>{
      const url=new URL(r.url());
      return r.request().method()==='GET'&&url.pathname===target&&url.searchParams.get('cutoff')===cutoff&&
        url.searchParams.get('unit')==='bundle'&&url.searchParams.get('bucket')==='usable'&&url.searchParams.get('threshold')===threshold;
    }),
    button(queue,'Find recounts').click()
  ]);
  assert.equal(response.status(),200,await response.text());
  const snapshot=await response.json();
  const table=queue.getByRole('table',{name:'Recount candidates',exact:true});
  await table.waitFor();
  if(expectedChange===null){
    assert.deepEqual(snapshot.items,[]);
    assert.equal(snapshot.nextAfterId,null);
    await queue.getByText('No matching counts.',{exact:true}).waitFor();
    assert.equal(await table.getByRole('row').filter({hasText:sku}).count(),0);
    return;
  }
  assert.equal(snapshot.items.length,1);
  assert.equal(snapshot.items[0].stockId,stockId);
  assert.equal(String(snapshot.items[0].matchedDelta),expectedChange);
  const row=table.getByRole('row').filter({hasText:sku});
  await row.waitFor();
  assert.ok((await row.locator('td').allTextContents()).some(value=>value.trim().replace('−','-')===expectedChange),'Recount candidate must display the signed usable change');
}

export async function verifyPhysicalStockCounts(page,fixture){
  const branch=fixture.ctx.branchIds[0],base='/v1/branches/'+branch+'/stock-counts',firstDate=afterToday(-1),today=afterToday(0);
  const sku='LAM-BUNDLE-301',item='Weathered wood laminate shingles',location='Fort Worth warehouse',bin='North A-7',basis='Packing slip PO-9011 establishes company ownership; five vendor-held bundles are separately tagged.';
  await openStockCounts(page);
  assert.equal(await page.getByRole('combobox',{name:/Stock count branch/}).inputValue(),branch);
  await button(page,'New stock count').click();
  const countFields={'Item code':sku,'Item name':item,Unit:'bundle',Location:location,'Bin (optional)':bin,'Count date':firstDate,
    'Count sheet reference':'Count sheet FW-1121, page 2','Ownership basis':basis,'Company usable':'12','Company damaged':'2','Company quarantined':'0','Third-party stock':'5'};
  for(const [name,value] of Object.entries(countFields))await label(page,name).fill(value);
  await displayedTotals(page,'Proposed count totals',[19,14,12]);
  const {event:first}=await savedCommand(page,base,()=>button(page,'Submit count for review').click()),path=base+'/'+first.stockId;
  assert.equal(first.status,'pending');checkQuantities(first,'12');
  for(const [key,value] of Object.entries({itemCode:sku,itemName:item,unit:'bundle',location,bin,countDate:firstDate,ownershipBasis:basis}))assert.equal(first.data[key],value);

  const row=session=>register(session).getByRole('row').filter({hasText:sku});
  async function openCount(session){
    return readOnClick(session,path,button(row(session),'Open count'));
  }
  const unreviewed=await returnToRegister(page);assert.equal(unreviewed.items.find(v=>v.stockId===first.stockId).accepted,null);
  const pending=await openCount(page);
  assert.equal(pending.canReview,false);assert.equal(pending.latest.sha256,first.sha256);
  await detail(page).getByText('Awaiting an independent count reviewer.',{exact:true}).waitFor();

  await withClaimReviewer(page,fixture,async reviewer=>{
    async function approve(note){
      await label(detail(reviewer),'Review note').fill(note);
      return (await savedCommand(reviewer,path,()=>button(detail(reviewer),'Accept count').click())).event;
    }
    const forReview=await openCount(reviewer);
    assert.equal(forReview.canReview,true);assert.equal(forReview.latest.sha256,first.sha256);
    const accepted=await approve('Counted the sealed bundles and matched the separate vendor stock to the packing slip.');
    assert.equal(accepted.status,'accepted');assert.notEqual(accepted.actor,first.actor);assert.equal(accepted.previousSha256,first.sha256);checkQuantities(accepted,'12');
    await returnToRegister(page);
    await openCount(page);
    await displayedTotals(detail(page),'Accepted count totals',[19,14,12]);
    await button(detail(page),'Record new edition').click();
    await label(page,'Count date').fill(today);
    await label(page,'Count sheet reference').fill('Follow-up count FW-1122, north rack');
    await label(page,'Company usable').fill('11');
    await label(page,'Reason for new edition').fill('Today’s signed recount found eleven company-usable bundles.');
    const {event:recount}=await savedCommand(page,path,()=>button(page,'Submit count for review').click());
    assert.equal(recount.status,'pending');assert.equal(recount.previousSha256,accepted.sha256);checkQuantities(recount,'11');

    const stillAccepted=await returnToRegister(reviewer);
    assert.equal(stillAccepted.items.find(v=>v.stockId===first.stockId).accepted.sha256,accepted.sha256);
    const awaiting=await openCount(reviewer);assert.equal(awaiting.latest.sha256,recount.sha256);
    const second=await approve('Independently checked the follow-up sheet and held vendor quantities.');
    assert.equal(second.status,'accepted');assert.equal(second.previousSha256,recount.sha256);checkQuantities(second,'11');
    await returnToRegister(page);
    const latest=await openCount(page);
    assert.equal(latest.latest.sha256,second.sha256);
    await displayedTotals(detail(page),'Accepted count totals',[18,13,11]);
    assert.deepEqual(latest.items.map(v=>v.sha256),[second.sha256,recount.sha256,accepted.sha256,first.sha256]);
    const original=await readOnClick(page,path+'/revisions/'+accepted.revision,button(detail(page),'Open edition '+accepted.revision));
    assert.deepEqual(original.event,accepted);
    const priorEdition=page.getByRole('region',{name:'Historical stock count edition'});
    await priorEdition.getByText(first.data.sourceReference,{exact:true}).waitFor();
    await displayedTotals(priorEdition,'Edition quantities',[19,14,12]);

    if(['P8B','P8C'].includes(fixture.phase)){
      const compare=page.getByRole('region',{name:'Compare accepted counts',exact:true});
      const diff=compare.getByRole('table',{name:'Count differences'});
      await diff.waitFor();
      assert.deepEqual(await diff.getByRole('row').filter({hasText:'Physically counted'}).locator('td').allTextContents(),['19','18','-1']);
      assert.deepEqual(await diff.getByRole('row').filter({hasText:'Third-party stock'}).locator('td').allTextContents(),['5','5','0']);
      const reason='One bundle issued to repair job FW-1122 between the two signed count sheets.';
      await label(compare,'Variance explanation').fill(reason);
      const saved=await savedCommand(page,path+'/variance',()=>button(compare,'Save explanation').click());
      assert.equal(saved.explanation.fromSha256,accepted.sha256);
      assert.equal(saved.explanation.toSha256,second.sha256);
      await compare.getByText(reason,{exact:true}).waitFor();
      await returnToRegister(reviewer);
      await openCount(reviewer);
      await reviewer.getByRole('group',{name:'Saved variance explanation'}).getByText(reason,{exact:true}).waitFor();
    }

    await returnToRegister(page);
    if(fixture.phase==='P8D'){
      const {verifyBlindRecount}=await import('./inventory-blind-recount.mjs');
      const workerFixture={...fixture,ctx:{...fixture.ctx,grants:['scope:read']}};
      await withClaimReviewer(page,workerFixture,async worker=>{
        const session=await (await worker.request.get(new URL('/auth/session',worker.url()).href)).json();
        assert.deepEqual(session.context.grants,['scope:read']);
        await verifyBlindRecount(page,worker,branch,{sku,stockId:first.stockId,assigneeId:session.context.subject,cutoff:today});
      },'warehouse-blind-counter',async()=>{});
      await returnToRegister(page);
    }
    if(fixture.phase==='P8C'){
      const stock={sku,stockId:first.stockId,cutoff:today};
      await verifyRecountThreshold(page,branch,{...stock,threshold:'1',expectedChange:'-1'});
      await verifyRecountThreshold(page,branch,{...stock,threshold:'2',expectedChange:null});
    }
    const [historicalResponse]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base&&new URL(r.url()).searchParams.get('cutoff')===firstDate),
      label(page,'Stock count cutoff').fill(firstDate)]);
    assert.equal(historicalResponse.status(),200,await historicalResponse.text());
    const historical=(await historicalResponse.json()).items.find(v=>v.stockId===first.stockId);assert.equal(historical.accepted.sha256,accepted.sha256);checkQuantities(historical.accepted,'12');
    await row(page).waitFor();
    for(const value of ['19','14','12'])await row(page).getByRole('cell',{name:value,exact:true}).waitFor();
    const historicDetail=await openCount(page);
    assert.equal(historicDetail.cutoff,firstDate);assert.equal(historicDetail.accepted.sha256,accepted.sha256);
    assert.equal(historicDetail.latest.sha256,second.sha256);
    await displayedTotals(detail(page),'Accepted count totals',[19,14,12]);
    if(['P8B','P8C'].includes(fixture.phase))await page.getByText('Two accepted counts through the selected date are needed for a comparison.',{exact:true}).waitFor();
    if(fixture.phase==='P8C')await verifyRecountThreshold(page,branch,{sku,stockId:first.stockId,cutoff:firstDate,threshold:'1',expectedChange:null});
  },'inventory-count-controller',openStockCounts);
  console.log('P8A signed-in Chromium entered a first physical stock count, independently accepted 19 physically counted bundles, 14 company-owned and 12 usable, then accepted a later recount. The original dated register and exact accepted edition remained available.');
  if(fixture.phase==='P8B')console.log('P8B signed-in Chromium compared the accepted 19 and 18 bundle counts, verified the zero third-party change, saved a pinned variance explanation and reopened it as the other reviewer.');
  if(fixture.phase==='P8D')console.log('P8D signed-in Chromium assigned a blind recount, confirmed the previous quantities were hidden, and reopened a separate worker’s 9/1/0/3 observation.');
  if(fixture.phase==='P8C')console.log('P8C signed-in Chromium found the usable shortfall of one bundle at threshold one, excluded it at threshold two, and excluded a later count from the earlier cutoff.');
}
