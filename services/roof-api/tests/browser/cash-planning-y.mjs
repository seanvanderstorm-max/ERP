import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';
import {approveCashSnapshot} from '../../dist/tests/helpers/fixture-cash-close.js';
import {act,base,choice,choosePlan,read} from './cash-planning-driver.mjs';
import {onClose} from './cash-planning-close.mjs';

export async function verify(harness){
  return onClose(harness,(f,s)=>approveCashSnapshot(f,s.outlay),async({team,active,snapshot})=>{
    const data={snapshot:choice(snapshot.sha256),reason:'Download the approved forecast for controller review.'};
    const saved=await act(team,'request_forecast_export',data);
    const [download]=await Promise.all([team.page.waitForEvent('download'),team.page.getByRole('button',{name:'Download approved forecast CSV'}).click()]);
    const stream=await download.createReadStream(),chunks=[];for await(const chunk of stream)chunks.push(chunk);
    const bytes=Buffer.concat(chunks);assert.equal(createHash('sha256').update(bytes).digest('hex'),saved.result.csvSha256);
    const rows=bytes.toString('utf8').trimEnd().split('\r\n');assert.equal(rows.length,14);assert.ok(rows[1].includes(',100000,60000,40000,120000,'));assert.ok(rows[13].includes('2026-03-30,2026-04-05'));
    await team.page.getByText('Downloaded CSV matches the approved export.').waitFor();
    const reader=await harness.login('finance-viewer',{grants:[...operatingGrants,...optionalOperatingGrants].filter(g=>g!=='finance:export')});await choosePlan(reader,active.planId);
    const forms=await read(reader,base+'/forms');assert.ok(!forms.forms.some(x=>x.action==='request_forecast_export'));
    await reader.page.getByRole('table',{name:'13-week cash forecast',exact:true}).waitFor();
    assert.equal(await reader.page.getByRole('button',{name:'Download approved forecast CSV',exact:true}).count(),0);
    const response=await reader.page.request.get(reader.origin+base+'/'+active.planId+'/exports/'+saved.revision+'.csv?sha256='+saved.sha256);
    assert.equal(response.status(),403);
    return 'downloaded and hashed the actual CSV, verified its thirteen approved weeks and $1,200 first-week closing, and confirmed a finance viewer without export permission could read the plan but could not download the file.';
  });
}
