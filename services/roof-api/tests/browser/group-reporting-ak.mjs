import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,base,choose,get,openedEdition,sourceScope} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
import {verifyWorkbookPages} from './group-reporting-scale.mjs';
export async function verify(harness){
  return withGroups(harness,'J',async({f,user,state,login})=>{
    const joined=await act(user,'aggregate_balances',{reason:'Verify the two entity books before any reciprocal elimination.'});
    assert.equal(joined.result.totals.debitCents,'2450000');assert.equal(joined.result.totals.creditCents,'2450000');
    const bank=joined.result.accounts.find(a=>a.code==='CASH');assert.equal(bank.sourceDebitCents,'430000');
    assert.deepEqual(new Set(bank.entries.map(i=>i.sourceEntityId)),new Set([f.admin.entityId,f.source.entityId]));
    const account=joined.result.accounts.find(a=>a.code==='G-REV');assert.equal(account.sourceCreditCents,'1000000');assert.equal(account.eliminationDebitCents,'0');
    await openedEdition(user,joined);
    const evidence=await groupDocument(f.db.pool,f.source,'documented-zero-close','account,debit_cents,credit_cents\nS-BANK,0,0\nS-CAP,0,0');
    const local=await login('source-zero-correction-reviewer',{scope:sourceScope});await choose(local,state.source.workbookId);
    const values={legalName:'Texas Supply Subsidiary',sourcePeriodStart:'2026-03-01',asOfOn:'2026-03-31',basis:'accrual',sourceReference:'Local wind-down statement',
      evidenceKind:'new_company_zero',reason:'Attempt to reset a book that already released nonzero balances.'};
    await act(local,'prepare_entity_balance',values,{status:409});
    assert.equal((await get(local,base+'/'+state.source.workbookId)).latest.sha256,state.source.sha256);
    const supported=await act(local,'prepare_entity_balance',{...values,evidenceKind:'private_document',evidence,rows:[
      {code:'S-BANK',label:'Operating bank',debitCents:'0',creditCents:'0'},{code:'S-CAP',label:'Contributed capital',debitCents:'0',creditCents:'0'}],
      reason:'Document the independently supportable change to zero for later review.'});
    assert.equal(supported.result.totalDebitCents,'0');assert.equal(supported.data.evidence.sha256,evidence.sha256);
    await verifyWorkbookPages(f,user);
    return 'combined $24,500 of debits and credits, traced $4,300 cash to both sources, required a supporting workpaper to replace previously released nonzero balances, and opened a workbook beyond 2,002 earlier records.';
  });
}
