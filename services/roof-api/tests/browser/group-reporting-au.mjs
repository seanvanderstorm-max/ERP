import assert from 'node:assert/strict';
import {act,editionOption} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
export async function verify(harness){
  return onStatements(harness,'T',async({user,state})=>{
    const out=await act(user,'prepare_group_balance_sheet',{trial:editionOption(state.trial),reason:'Check current earnings and the consolidated balance sheet equation.'});
    const s=out.result.statement;assert.deepEqual([s.assetsCents,s.liabilitiesCents,s.equityBeforeEarningsCents,s.currentEarningsCents,s.equityCents,s.differenceCents],
      ['430000','0','402500','27500','430000','0']);
    const region=user.page.getByRole('region',{name:'Group balance sheet',exact:true});await region.getByText('Current earnings $275.00 · Total equity $4,300.00',{exact:true}).waitFor();
    return 'tied $4,300 in assets to $4,025 in equity before earnings plus $275 of March earnings, with zero group liabilities and a zero-dollar balance sheet difference.';
  });
}
