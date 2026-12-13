import assert from 'node:assert/strict';
import {measures} from '../../dist/src/operating-baselines/definitions.js';
import {baselineExample} from '../../dist/tests/helpers/baseline-example.js';
import {branchAId} from '../../dist/tests/helpers/principals.js';

export async function checkContributorSearchBrowser({phase,key,db,login,errors,subtotal=false,remainder=false,priority=false}){
  const m=measures.find(item=>item.key===key),fixture=await baselineExample(db,m,true);
  const {page}=await login('weekly-record-reviewer');
  await page.getByText('Operating baselines',{exact:true}).click();
  await page.getByLabel('Operating branch').selectOption(branchAId);
  await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
  await page.getByLabel('Operating cutoff date').fill('2025-02-07');
  await page.getByText('Compare operating weeks',{exact:true}).click();
  await page.getByText('Review against a time target',{exact:true}).click();
  await page.getByLabel('Target duration').fill(m.to?'3':'42');
  await page.getByRole('button',{name:'Review time target',exact:true}).click();
  const region=page.getByRole('region',{name:'Time target results'});
  await region.getByRole('button',{name:'Review changes across records'}).click();
  const register=region.getByRole('region',{name:'Weekly record movement'});
  const choose=register.getByRole('combobox',{name:'Record change'});
  await register.getByRole('button',{name:'Reconcile weekly totals'}).click();
  const totals=register.getByRole('region',{name:'Weekly total reconciliation'});
  await totals.locator('strong').filter({hasText:m.to?'5 hr removed':'24 hr added'}).waitFor();
  await totals.getByText(m.to?/Week ending 2025-01-31 · 6 hr over target · 2 visits/:/Week ending 2025-01-31 · 0 min over target · 1 visit/).waitFor();
  await totals.getByText(m.to?/Week ending 2025-02-07 · 1 hr over target · 1 visit/:/Week ending 2025-02-07 · 24 hr over target · 1 visit/).waitFor();
  if(phase==='P9BNT'||phase==='P9BRO')assert.ok(await totals.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Reconciliation overflowed the phone');
  if(phase==='P10A'||priority){
    const suggestion=totals.getByRole('region',{name:'Suggested review'});
    if(m.to){
      await suggestion.getByText('No group added time over target.').waitFor();
      assert.equal(await suggestion.getByRole('button').count(),0);
    }else{
      await suggestion.getByRole('button',{name:'Review Time over target increased · 24 hr added'}).click();
      assert.equal(await choose.inputValue(),'increased');
      const records=register.getByRole('list',{name:'Records by weekly change'});
      await records.getByRole('button').click();
      await register.getByRole('region',{name:'Record week comparison'}).waitFor();
      await register.getByRole('button',{name:'Back to record changes'}).click();
      await register.getByRole('button',{name:'Reconcile weekly totals'}).click();
      await suggestion.waitFor();
    }
    if(phase==='P10CV'){
      const inputs=totals.locator('details[aria-label="Suggested review inputs"]');
      await inputs.locator('summary').click();
      await inputs.getByText('Previous week group total · 0 min over target · 1 visit').waitFor();
      await inputs.getByText('Selected week group total · 24 hr over target · 1 visit').waitFor();
      await inputs.getByText('24 hr added across 1 record').waitFor();
    }
  }
  const [download]=await Promise.all([page.waitForEvent('download'),register.getByRole('button',{name:'Download reconciliation CSV'}).click()]);
  assert.equal(download.suggestedFilename(),'roofus-weekly-'+key+'-2025-02-07-'+(m.to?'180':'2520')+'min.csv');
  const csv=await (await import('node:stream/consumers')).text(await download.createReadStream());
  const lines=csv.trimEnd().split('\r\n');assert.equal(lines.length,7);
  assert.deepEqual(lines[1].split(',').slice(-7),m.to?['all','1','2','1','21600','3600','-18000']:['all','1','1','1','0','86400','86400']);
  assert.ok(!csv.includes(fixture.id));
  await register.getByText('Worksheet verified against the displayed totals.',{exact:true}).waitFor();
  const panel=register.getByRole('region',{name:'Saved worksheet comparison'});
  const input=panel.getByLabel('Check a saved worksheet');
  const check=text=>input.setInputFiles({name:'review.csv',mimeType:'text/csv',buffer:Buffer.from(text)});
  await check(csv);
  await panel.getByText('All six rows match the current worksheet.').waitFor();
  const altered=lines.slice();
  altered[1]=altered[1].replace(/,-?\d+$/,',17');
  await check(altered.join('\n'));
  await panel.getByText('1 figure differs from current totals.').waitFor();
  await panel.getByText('All records · Net contribution seconds').waitFor();
  await panel.getByText('Saved 17 · Current '+(m.to?(-18000).toLocaleString('en-US'):(86400).toLocaleString('en-US'))).waitFor();
  const trace=panel.getByRole('region',{name:'Trace worksheet differences'});
  assert.equal(await trace.getByRole('button',{name:/Inspect records/}).count(),5);
  await trace.getByRole('button',{name:'Inspect records · Unchanged'}).click();
  await trace.getByText('0 current records in this group.').waitFor();
  await trace.getByRole('button',{name:'Back to worksheet differences'}).click();
  const group=m.to?'Decreased':'Increased',changedGroup=lines.slice();
  const n=m.to?3:2;
  changedGroup[n]=changedGroup[n].replace(/,-?\d+$/,',25');
  await check(changedGroup.join('\n'));
  await panel.getByText(group+' · Net contribution seconds').waitFor();
  assert.equal(await trace.getByRole('button',{name:/Inspect records/}).count(),1);
  await trace.getByRole('button',{name:'Inspect records · '+group}).click();
  const contributor=trace.getByRole('list',{name:'Records by weekly change'}).getByRole('button');
  const inputTerm=trace.getByLabel('Find a contributor');
  const find=async term=>{await inputTerm.fill(term);await trace.getByRole('button',{name:'Search contributors'}).click();};
  const summary=trace.getByRole('region',{name:'Matching contributor subtotal'});
  await find('absent contributor');
  await trace.getByText('0 of 1 current records match “absent contributor”.').waitFor();
  if(subtotal)await summary.getByText("No matching records to total.").waitFor();
  if(remainder){
    await trace.getByText('Records outside this search (1)').click();
    await trace.getByText((m.to?'5 hr removed':'24 hr added')+' across the remaining records.').waitFor();
  }
  assert.equal(await contributor.count(),0);
  const term=fixture.id.toUpperCase();
  await find(term);await trace.getByText('1 of 1 current records match “'+term+'”.').waitFor();
  if(subtotal){
    await summary.getByText(m.to?'Week ending 2025-01-31 · 6 hr over target · 2 visits':'Week ending 2025-01-31 · 0 min over target · 1 visit').waitFor();
    await summary.getByText(m.to?'Week ending 2025-02-07 · 1 hr over target · 1 visit':'Week ending 2025-02-07 · 24 hr over target · 1 visit').waitFor();
    await summary.getByText(m.to?'5 hr removed across 1 matching record':'24 hr added across 1 matching record').waitFor();
  }
  if(remainder){
    await trace.getByText('Records outside this search (0)').click();
    await trace.getByText('No other records in this group.').waitFor();
  }
  await contributor.click();
  const tracedWeek=trace.getByRole('region',{name:'Selected week',exact:true});
  await tracedWeek.getByRole('button',{name:'View visits (1)'}).click();
  await tracedWeek.getByText('Source revisions',{exact:true}).click();
  await tracedWeek.getByRole('list',{name:'Retained source revisions'}).waitFor();
  assert.ok((await tracedWeek.innerText()).includes(fixture.id));
  await trace.getByRole('button',{name:'Back to contributing records'}).click();
  await contributor.waitFor();assert.equal(await inputTerm.inputValue(),term);
  if(subtotal)await summary.waitFor();
  await trace.getByRole('button',{name:'Clear contributor search'}).click();
  await trace.getByText('1 current record in this group.').waitFor();
  if(subtotal)assert.equal(await summary.count(),0);
  await trace.getByRole('button',{name:'Back to worksheet differences'}).click();
  await panel.getByText(group+' · Net contribution seconds').waitFor();
  await check(csv.replaceAll('2025-02-07','2025-02-14'));
  await panel.getByRole('alert').filter({hasText:'different reporting selection'}).waitFor();
  await check(lines.slice(0,-1).join('\n'));
  await panel.getByRole('alert').filter({hasText:'complete RoofUs reconciliation CSV'}).waitFor();
  await check('\uFEFF'+[lines[0],...lines.slice(1).reverse()].join('\n'));
  await panel.getByText('All six rows match the current worksheet.').waitFor();
  if(phase==='P9BNT'||phase==='P9BRO')assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Saved worksheet controls overflowed the phone');
  await totals.getByRole('button',{name:m.to?'Time over target decreased (1)':'Time over target increased (1)'}).click();
  const list=register.getByRole('list',{name:'Records by weekly change'});
  await list.getByText(m.to?'5 hr less over target':'24 hr more over target',{exact:true}).waitFor();
  const caption=await list.getByRole('button').innerText();await list.getByRole('button').click();
  const comparison=register.getByRole('region',{name:'Record week comparison'});
  const week=comparison.getByRole('region',{name:'Selected week',exact:true});
  await week.getByRole('button',{name:'View visits (1)'}).click();
  const visits=week.getByRole('list',{name:'Measured observations'});
  await visits.getByText('Source revisions',{exact:true}).click();
  await visits.getByRole('list',{name:'Retained source revisions'}).waitFor();
  assert.ok((await visits.innerText()).includes(fixture.id));
  if(caption.startsWith('PO-'))assert.ok((await visits.innerText()).includes(caption.split(' · ')[0]));
  await register.getByRole('button',{name:'Back to record changes'}).click();
  await list.getByRole('button',{name:caption,exact:true}).waitFor();
  assert.equal(await choose.inputValue(),m.to?'decreased':'increased');
  if(phase==='P9AUS')assert.ok(await register.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Register overflowed the phone');
  await region.getByRole('button',{name:'Return to weekly observations'}).click();
  await region.getByLabel('Week to inspect').waitFor();assert.deepEqual(errors,[]);
  if(phase==='P10A'||priority)console.log(phase+' signed-in Chromium verified review priority for '+m.title+' and inspected the suggestion.');
  else if(remainder)console.log(phase+' signed-in Chromium reconciled records outside the search for '+m.title+', checked empty and complete matches and followed the contributing source.');
  else if(subtotal)console.log(phase+' signed-in Chromium reconciled contributor subtotals for '+m.title+', checked both weeks and the net change, and restored the subtotal after inspecting its source.');
  else console.log(phase+' signed-in Chromium searched worksheet contributors for '+m.title+', verified a missing and matching record, inspected its source revision, restored the search and cleared the filter.');
}
