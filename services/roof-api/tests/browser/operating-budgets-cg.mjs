import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createBudgetActualSeal} from '../../dist/tests/helpers/fixture-budget-seal.js';
import {act,base,pin,read,recordedScreen} from './operating-budgets-driver.mjs';
import {actualCase,firstMonth,makeRows} from './operating-budgets-actuals.mjs';

export async function verify(harness){
  const {session,sample,events,login,admin,reviewer,ops}=await actualCase(harness,'CG',{scenario:true});
  const event=await act(session,'export_outlook',sample);
  await recordedScreen(session,event);
  const [download]=await Promise.all([
    session.page.waitForEvent('download'),session.page.getByRole('button',{name:'Download approved outlook CSV',exact:true}).click()
  ]);
  const contents=await readFile(await download.path(),'utf8');
  assert.equal(createHash('sha256').update(contents).digest('hex'),event.result.csvSha256);
  assert.equal(download.suggestedFilename(),event.result.filename);
  const records=contents.trimEnd().split(/\r?\n/);
  assert.equal(records.length-1,event.result.rowCount);
  const actual=records.filter(row=>row.startsWith('month_total,USD,2026-01,actual,'));
  assert.equal(actual.length,1);assert.match(actual[0],/,37500,37500,/);
  const future=records.filter(row=>row.startsWith('month_total,')&&row.includes(',scenario,'));
  assert.equal(future.length,11);
  assert.ok(future.every(row=>row.includes(events.P9BY.sha256)));
  assert.ok(actual.every(row=>!row.includes(events.P9BY.sha256)));
  assert.ok(records.at(-1).includes(events.CD.result.netIncomeCents));
  assert.match(contents,/"'\+ Three service invoices/);
  const correction=await createBudgetActualSeal(harness.db,admin.ctx,reviewer.ctx,{month:firstMonth,balances:makeRows('42500')});
  const updated=await ops.save('attach_sealed_actuals',{seal:correction.groupPin,month:firstMonth,reason:'Retain the corrected January income of $425.'},event);
  const outlook=await ops.save('build_rolling_outlook',{throughMonth:firstMonth,scenarioComparison:pin(events.P9BY),reason:'Calculate the outlook using the corrected source and the same future scenario.'},updated);
  assert.equal(BigInt(outlook.result.netIncomeCents)-BigInt(events.CD.result.netIncomeCents),5000n);
  const url=base+'/'+event.workbookId+'/exports/'+event.revision+'.csv?sha256='+event.sha256;
  const archived=await session.page.request.get(new URL(url,session.origin).href);
  assert.equal(archived.status(),200);assert.equal(await archived.text(),contents);
  const noExport=await login('viewer-without-export',{grants:session.ctx.grants.filter(g=>g!=='finance:export')});
  await noExport.page.getByRole('combobox',{name:'Budget workbooks',exact:true}).selectOption(event.workbookId);
  await noExport.page.getByRole('heading',{name:'Texas annual operating budget',exact:true}).waitFor();
  assert.equal(await noExport.page.getByRole('button',{name:'Download approved outlook CSV',exact:true}).count(),0);
  await read(noExport,url,403);
  return 'verified the approved CSV’s exact bytes, twelve monthly rows and spreadsheet-safe explanation, preserved its $375 January result after a corrected $425 close, and denied the file to a finance user without export access.';
}
