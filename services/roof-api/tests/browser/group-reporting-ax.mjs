import assert from 'node:assert/strict';
import {verifyBookValue} from '../../dist/tests/helpers/fixture-group-ownership.js';
import {act,choose,editionOption,openedEdition} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
import {verifyStartupClose} from './group-reporting-startup.mjs';
export async function verify(harness){
  return onStatements(harness,'V',async({user,state,f,login})=>{
    const selection={trial:editionOption(state.trial),balanceSheet:editionOption(state.bs),incomeStatement:editionOption(state.pl),reason:'Review all period statements and ownership treatment.'};
    await act(user,'prepare_group_close',selection,{status:409});
    const choice={trial:editionOption(state.trial),subsidiaryId:f.source.entityId,treatment:'unresolved_complex',reason:'Ownership basis requires controller investigation.'};
    await act(user,'assess_group_ownership',choice);
    await act(user,'prepare_group_close',selection,{status:409});
    const ownership=await act(user,'assess_group_ownership',{...choice,treatment:'no_book_investment',reason:'Both source reports confirm this management example contains no parent investment balance.'});
    const prepared=await act(user,'prepare_group_close',selection);
    const input={prepared:editionOption(prepared),decision:'approve',reason:'Different controller checked ownership, statement balance, and $275 earnings.'};
    await act(user,'review_group_close',input,{status:409});
    const second=await login('independent-group-controller');await choose(second,prepared.workbookId);
    const approval=await act(second,'review_group_close',input);
    assert.notEqual(approval.actor,ownership.actor);assert.notEqual(approval.actor,prepared.actor);
    assert.equal(approval.result.netIncomeCents,'27500');assert.equal(approval.result.packetSha256,prepared.result.packet.packetSha256);
    await openedEdition(second,approval);
    let investmentAssessment;
    const signedInAssessment={...f,saveGroup:async(action,data,head,actor)=>{
      if(action!=='assess_group_ownership')return f.saveGroup(action,data,head,actor);
      await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
      investmentAssessment=await act(user,action,{trial:editionOption(data.trial),subsidiaryId:data.subsidiaryId,treatment:data.treatment,
        investmentCode:data.investmentCode,equityCode:data.equityCode,adjustment:editionOption(data.adjustment),reason:data.reason});
      return investmentAssessment;
    }};
    await verifyBookValue(signedInAssessment,state,approval);
    assert.equal(investmentAssessment.result.bookValueCents,'200000');
    const detail=await openedEdition(user,investmentAssessment);assert.match(await detail.innerText(),/2,000\.00/);
    await verifyStartupClose(harness);
    return 'approved the $275 group close and a separate $2,000 ownership elimination, and independently closed a new parent-only company at zero, then at $375 of earnings entered from its own records, without calling an accounting provider.';
  });
}
