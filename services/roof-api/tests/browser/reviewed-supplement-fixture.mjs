import assert from 'node:assert/strict';
import {enterScopeSource} from './scope-source-entry.mjs';
import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {openWorksheet,saveWorksheet,setDecision,worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function savedCommand(page,path,click){
  const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname===path),click()]);
  assert.equal(response.status(),201,await response.text());return response.json();
}
export async function makeReviewedSupplement(page,fixture,{both=false,title='Field scope supplement'}={}){
  const sources={};
  for(const side of ['carrier','contractor']){
    const left=side==='carrier';
    sources[side]=await enterScopeSource(page,side,side+' written estimate',[
      {code:'RF',amount:left?'100.00':'120.00',sourceLocator:left?'Carrier sheet A / line 8':'Site worksheet B / line 12',
       measuredQuantity:left?'20':'22',measuredUnit:'SQ',purchaseQuantity:left?'21':'24',purchaseUnit:'SQ',
       wasteBasis:left?'Field cuts on diagram A':'Crew waste worksheet page B',
       prepare:async(group,n)=>{
         await group.getByText('Scope inclusion or exclusion',{exact:true}).click();
         await group.getByLabel('Scope status '+n,{exact:true}).selectOption(left?'excluded':'included');
         await group.getByLabel('Scope reason '+n,{exact:true}).fill(left?'Owner supplies ridge vent':'Crew supplies and installs ridge vent');
       }},
      {code:'FLASH',amount:left?'40.00':'55.00',sourceLocator:'Detail F2'}
    ]);
  }
  const sheet=await openWorksheet(page);
  await button(sheet,'Prepare variance worksheet').click();
  for(const code of ['RF','FLASH'])await setDecision(sheet,code,'pursue_supplement','Approved basis to pursue the '+code+' difference.');
  await saveWorksheet(page,fixture.claim.id,'Submit worksheet for review');
  let approved;
  await withClaimReviewer(page,fixture,async reviewer=>{
    await openWorksheet(reviewer);approved=await saveWorksheet(reviewer,fixture.claim.id,'Approve variance worksheet');
  });
  const amount=both?'35.00':'20.00';
  await button(page,'Open supplements in Contracts').click();
  await button(page,'New supplement').click();await page.getByLabel('Supplement title').fill(title);
  await page.getByLabel('Requested amount observed').fill(amount);
  const {record}=await savedCommand(page,'/v1/supplements',()=>button(page,'Save supplement').click());
  const base='/v1/supplements/'+record.id;
  const links=page.getByRole('region',{name:'Supplement worksheet links'});
  await button(links,'Open worksheet links').click();
  for(const code of both?['RF','FLASH']:['RF'])await links.getByRole('checkbox',{name:new RegExp(code)}).check();
  const linked=await savedCommand(page,base+'/worksheet-links',()=>button(links,'Link selected lines to supplement').click());
  await links.getByText('Linked $'+amount+' of approved lines.').waitFor();
  const preview=page.getByRole('region',{name:'Supplement package preview',exact:true});
  await button(preview,'Preview supplement package').click();
  const editions=preview.getByRole('region',{name:'Supplement package editions',exact:true});
  await button(editions,'Open saved editions').click();
  await editions.getByLabel('Preparer note').fill('Detail schedule and approved quantities for office review');
  const saved=await savedCommand(page,base+'/package-editions',()=>button(editions,'Save package edition').click());
  await editions.getByText('Saved package edition 1.').waitFor();
  return {sources,approved,record,base,links,linked,preview,editions,saved,amount,title};
}
