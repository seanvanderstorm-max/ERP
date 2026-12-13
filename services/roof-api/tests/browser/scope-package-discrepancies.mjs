import assert from 'node:assert/strict';
import {makeReviewedSupplement} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function verifyPackageDiscrepancies(page,fixture){
  const {sources,approved,base,links,linked,preview,editions,saved}=await makeReviewedSupplement(page,fixture);
  const edition=saved.edition,path=base+'/package-preview/discrepancies';
  async function read(container,revision){
    const area=container.getByRole('region',{name:'Reviewed discrepancy evidence',exact:true});
    const [r]=await Promise.all([
      page.waitForResponse(r=>{
        const u=new URL(r.url());return r.request().method()==='GET'&&u.pathname===path&&u.searchParams.get('editionRevision')===revision;
      }),button(area,'Show reviewed discrepancy evidence').click()
    ]);
    assert.equal(r.status(),200,await r.text());
    const query=new URL(r.url()).searchParams,data=await r.json();
    assert.equal(query.get('sourceSha256'),data.sourceSha256);assert.equal(data.financialEffect,'none');
    return {area,data};
  }
  async function inspect({area,data}){
    assert.deepEqual(data.items.map(i=>i.key),['RF']);const item=data.items[0];
    assert.equal(item.link.sha256,linked.event.sha256);assert.equal(item.worksheet.sha256,approved.sha256);
    assert.equal(item.carrierSource.sha256,sources.carrier.sha256);assert.equal(item.contractorSource.sha256,sources.contractor.sha256);
    assert.deepEqual(item.line,approved.lines.find(l=>l.code==='RF'));
    const article=area.getByRole('article',{name:'Package discrepancy RF',exact:true});
    for(const [name,key,values] of [
      ['Carrier worksheet source','carrier',['Carrier sheet A / line 8','Measured 20 SQ','Purchase 21 SQ','Owner supplies ridge vent','Field cuts on diagram A']],
      ['Contractor worksheet source','contractor',['Site worksheet B / line 12','Measured 22 SQ','Purchase 24 SQ','Crew supplies and installs ridge vent','Crew waste worksheet page B']]
    ]){
      const source=article.getByRole('region',{name,exact:true});
      await source.getByRole('heading',{name,exact:true}).waitFor();const text=await source.innerText();
      for(const value of [sources[key].sourceReference,...values])assert.ok(text.includes(value),text);
      await source.getByText('Source checksum',{exact:true}).click();
      await source.getByText(sources[key].sha256,{exact:true}).waitFor();
    }
    assert.equal(await area.getByRole('article',{name:'Package discrepancy FLASH',exact:true}).count(),0);
  }
  const current=await read(preview,null);assert.equal(current.data.edition,null);assert.equal(current.data.sourceSha256,edition.sourceSha256);
  await inspect(current);
  await button(links,'View linked line history').click();
  const linkHistory=links.getByRole('region',{name:'Linked line history',exact:true});
  await linkHistory.getByText(/Link 1 · \$20.00 · RF/).click();await button(linkHistory,'Correct this link').click();
  await links.getByLabel('Reason for correction').fill('Remove this item from the current draft while retaining the first edition.');
  await links.getByRole('checkbox',{name:'Confirm release of $20.00 from link 1',exact:true}).check();
  await button(links,'Confirm link correction').click();await links.getByText('Released $20.00 from link 1.').waitFor();
  await preview.getByText('$20.00 released through 1 correction.').waitFor();
  const fresh=await read(preview,null);assert.deepEqual(fresh.data.items,[]);assert.notEqual(fresh.data.sourceSha256,edition.sourceSha256);
  await button(editions,'Inspect edition 1').click();
  const savedPreview=editions.getByRole('region',{name:'Saved edition contents',exact:true});
  const historical=await read(savedPreview,'1');
  assert.equal(historical.data.edition.id,edition.id);assert.equal(historical.data.edition.sha256,edition.sha256);
  assert.equal(historical.data.sourceSha256,edition.sourceSha256);await inspect(historical);
  console.log('P7HT signed-in Chromium opened the selected discrepancy’s original measurement, purchase quantities, exclusions and source references; withdrawing the current link removed it only from the live draft, while the saved edition retained both signed source checksums.');
}
