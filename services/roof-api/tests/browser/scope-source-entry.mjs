import assert from 'node:assert/strict';

export async function saveScopeSource(page,side){
  const noun=side==='carrier'?'carrier estimate':'contractor scope';
  const endpoint=side==='carrier'?'/carrier-estimate':'/contractor-scope';
  const panel=page.getByRole('region',{name:side==='carrier'?'Carrier estimate':'Contractor scope',exact:true});
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname.endsWith(endpoint)),
    panel.getByRole('button',{name:'Save '+noun,exact:true}).click()
  ]);
  assert.equal(response.status(),201,await response.text());
  return (await response.json()).event;
}

export async function enterScopeSource(page,side,reference,lines){
  const isCarrier=side==='carrier',title=isCarrier?'Carrier estimate':'Contractor scope';
  const groupName=isCarrier?'Estimate line':'Scope line',noun=title.toLowerCase();
  const panel=page.getByRole('region',{name:title,exact:true});
  const click=name=>panel.getByRole('button',{name,exact:true}).click();
  await click('Open '+noun);await click('Enter '+noun);
  await panel.getByLabel(title+' reference',{exact:true}).fill(reference);
  for(const [index,line] of lines.entries()){
    if(index)await click('Add '+groupName.toLowerCase());
    const number=index+1,group=panel.getByRole('group',{name:groupName+' '+number,exact:true});
    const field=name=>group.getByLabel(name,{exact:true});
    await field('Line code').fill(line.code);
    await field('Line description').fill('Observed scope '+line.code);
    await field('Line amount (USD)').fill(line.amount);
    if(line.sourceLocator!==undefined)await field('Source locator '+number).fill(line.sourceLocator);
    if(line.quantity!==undefined){
      await field('Quantity '+number).fill(line.quantity);
      await field('Unit '+number).selectOption(line.unit);
    }
    if(line.rate!==undefined){
      await field('Unit rate '+number).fill(line.rate);
      await field('Rate unit '+number).selectOption(line.rateUnit);
    }
    if(line.measuredQuantity!==undefined||line.purchaseQuantity!==undefined||line.wasteBasis!==undefined){
      await group.getByText('Measured quantity and waste',{exact:true}).click();
      if(line.measuredQuantity!==undefined){
        await field('Measured quantity '+number).fill(line.measuredQuantity);
        await field('Measured unit '+number).selectOption(line.measuredUnit);
      }
      if(line.purchaseQuantity!==undefined){
        await field('Purchase quantity '+number).fill(line.purchaseQuantity);
        await field('Purchase unit '+number).selectOption(line.purchaseUnit);
      }
      if(line.wasteBasis!==undefined)await field('Waste basis '+number).fill(line.wasteBasis);
    }
    if(line.prepare)await line.prepare(group,number);
  }
  return saveScopeSource(page,side);
}

export async function openScopeComparison(page){
  const panel=page.getByRole('region',{name:'Claim scope comparison',exact:true});
  await panel.getByRole('button',{name:'Compare carrier and contractor scope',exact:true}).click();
  const table=panel.getByRole('table');
  await table.getByRole('columnheader',{name:'Carrier estimate',exact:true}).waitFor();
  return {panel,cell:async(code,heading)=>{
    const headings=await table.getByRole('columnheader').allTextContents(),index=headings.indexOf(heading);
    assert.ok(index>=0,'Missing comparison column '+heading);
    const row=table.getByRole('row').filter({has:page.getByRole('rowheader',{name:code,exact:true})});
    return row.locator(':scope > *').nth(index).innerText();
  }};
}

export async function reopenSavedClaim(page){
  await page.reload();
  await navigateToSavedClaim(page);
}

export async function navigateToSavedClaim(page){
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Jobs',exact:true}).click();
  const job=page.getByRole('article').filter({has:page.getByText('Manual estimate job',{exact:true})});
  await job.getByRole('button',{name:'Open job',exact:true}).click();
  await page.getByRole('button',{name:'Open this job’s claims',exact:true}).click();
  await page.getByRole('button',{name:'Open claim',exact:true}).click();
}
