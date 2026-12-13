import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {act,base,choose,editionOption,get} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
export async function verify(harness){
  return onStatements(harness,'X',async({user,state,login})=>{
    const request=await act(user,'request_group_export',{approval:editionOption(state.approval),reason:'Export the fully reviewed March group statements.'});
    const [file]=await Promise.all([user.page.waitForEvent('download'),user.page.getByRole('button',{name:'Download approved group CSV',exact:true}).click()]);
    const text=await readFile(await file.path(),'utf8');
    assert.equal(createHash('sha256').update(text).digest('hex'),request.result.csvSha256);
    const rows=text.trimEnd().split('\r\n');assert.equal(rows.length,request.result.rowCount+1);
    assert.ok(rows.slice(1).every(r=>r.endsWith(request.result.packetSha256)));
    assert.ok(rows.some(r=>r.includes('income_statement,summary,"","Net income",,,27500,')));
    assert.ok(rows.some(r=>r.includes('balance_sheet,summary,"","Total assets",,,430000,')));
    assert.ok(rows.some(r=>r.includes('trial_balance,total,"","Total adjusted balances",452500,452500,,')));
    const no=await login('restricted-finance-reader',{grants:user.ctx.grants.filter(g=>g!=='finance:export')});await choose(no,request.workbookId);
    await no.page.getByRole('heading',{name:state.group.result.title??'Texas Roofing Group',exact:true}).waitFor();
    assert.equal(await no.page.getByRole('button',{name:'Download approved group CSV',exact:true}).count(),0);
    await get(no,base+'/'+request.workbookId+'/exports/'+request.revision+'.csv?sha256='+request.sha256,403);
    return 'downloaded the actual approved CSV, verified its byte fingerprint and $4,525 trial, $4,300 assets and $275 income, and denied the download to a reader without export permission.';
  });
}
