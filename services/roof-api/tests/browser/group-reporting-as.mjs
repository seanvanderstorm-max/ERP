import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,choose,editionOption,openedEdition,pin,post} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
import {adjustmentRows} from './group-reporting-ar.mjs';
export async function verify(harness){
  return withGroups(harness,'P',async({user,extra,login})=>{
    const draft=await act(user,'propose_adjustment',{label:'External job-cost accrual',evidence:extra.evidence,rows:adjustmentRows,reason:'Document a $25 group-only accrual.'});
    const approval={adjustment:editionOption(draft),reason:'Verified the two supported group-only lines and their entity scope.'};
    await act(user,'approve_adjustment',approval,{status:409});
    const controller=await login('independent-controller');await choose(controller,draft.workbookId);
    const saved=await act(controller,'approve_adjustment',approval);
    assert.notEqual(draft.actor,saved.actor);assert.equal(saved.data.adjustment.sha256,draft.sha256);await openedEdition(controller,saved);
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    const replacement=await act(user,'propose_adjustment',{label:'Unnecessary duplicate accrual',evidence:extra.evidence,rows:adjustmentRows,reason:'Submit a second proposed accrual to the controller.'});
    await controller.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    const rejection=await act(controller,'reject_adjustment',{adjustment:editionOption(replacement),reason:'Original approved adjustment already recognizes this cost.'});
    assert.equal(rejection.result.state,'rejected');assert.equal(rejection.data.adjustment.sha256,replacement.sha256);
    await post(controller,'approve_adjustment',{adjustment:pin(replacement),reason:'The return is a final decision on this edition.'},rejection,{status:409});
    return 'blocked self-review, let another controller approve the exact $25 supported adjustment, and prevented later approval of a separately returned duplicate.';
  },{prepare:async f=>({evidence:await groupDocument(f.db.pool,f.admin,'adjustment-evidence','account,debit_cents,credit_cents\nCOST,2500,0\nEQUITY,0,2500')})});
}
