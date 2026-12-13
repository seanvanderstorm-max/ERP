import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,base,openedEdition} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';

export const adjustmentRows=[{code:'COST',label:'Outside cost adjustment',debitCents:'2500',creditCents:'0'},
  {code:'EQUITY',label:'Capital adjustment',debitCents:'0',creditCents:'2500'}];
export async function verify(harness){
  return withGroups(harness,'P',async({f,user,state,extra})=>{
    const source=(await f.get(base+'/'+state.source.workbookId,'source')).json().latest;
    const input={label:'External job-cost accrual',evidence:extra.evidence,rows:adjustmentRows,reason:'Reconcile a $25 group reporting difference to attached support.'};
    const wrong=structuredClone(input);wrong.rows[1].creditCents='2400';await act(user,'propose_adjustment',wrong,{status:400});
    const saved=await act(user,'propose_adjustment',input);
    assert.equal(saved.data.evidence.sha256,extra.evidence.sha256);assert.deepEqual(saved.data.rows.map(r=>r.code),['COST','EQUITY']);
    const entry=await openedEdition(user,saved);assert.match(await entry.innerText(),/25\.00/);
    assert.equal((await f.get(base+'/'+state.source.workbookId,'source')).json().latest.sha256,source.sha256);
    return 'rejected an unbalanced group-only adjustment, recorded the documented $25 debit and credit for review, and verified that no change reached the source workbook.';
  },{prepare:async f=>({evidence:await groupDocument(f.db.pool,f.admin,'outside-job-cost','account,debit_cents,credit_cents\nCOST,2500,0\nEQUITY,0,2500')})});
}
