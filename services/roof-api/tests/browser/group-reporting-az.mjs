import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,base,editionOption,get,otherScope,pin} from './group-reporting-driver.mjs';
import {onStatements} from './group-reporting-close.mjs';
export async function verify(harness){
  return onStatements(harness,'X',async({state,user,f,db,login})=>{
    const sealed=await act(user,'seal_group_close',{approval:editionOption(state.approval),reason:'Retain the reviewed March group totals and original source workpapers.'});
    const path=base+'/'+sealed.workbookId+'/reconciliation/'+sealed.revision+'?sha256=';
    async function reproduce(){
      const [reply]=await Promise.all([user.page.waitForResponse(r=>r.request().method()==='GET'&&r.url()===new URL(path+sealed.sha256,user.origin).href),
        user.page.getByRole('button',{name:'Reproduce sealed group close',exact:true}).click()]);
      assert.equal(reply.status(),200);return reply.json();
    }
    const initial=await reproduce();assert.equal(initial.verified,true);assert.equal(initial.income.netIncomeCents,'27500');assert.equal(initial.balance.assetsCents,'430000');
    assert.equal(initial.packet.packetSha256,state.approval.result.packetSha256);assert.notEqual(initial.approval.actor,initial.prepared.actor);
    assert.ok(initial.traces.find(t=>t.code==='G-REV').sourceEditions.some(r=>r.evidenceSha256===state.parentDocument.sha256));
    await get(user,path+'1'.repeat(64),409);
    const unrelated=await login('unaffiliated',{scope:await otherScope(db)});await get(unrelated,path+sealed.sha256,404);
    const rows=state.sourceBalance.data.rows.map(r=>r.code==='S-BANK'?{...r,debitCents:'181000'}:r.code==='S-COST'?{...r,debitCents:'19000'}:r);
    const evidence=await groupDocument(f.db.pool,f.source,'march-amended', ['code,dr,cr',...rows.map(r=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n'));
    const corrected=await f.saveGroup('prepare_entity_balance',{...state.sourceBalance.data,rows,evidence,sourceReference:'Revised March local trial',reason:'Subsidiary corrected a ten-dollar cash expense.'},state.source,'source');
    const cert=await f.saveGroup('certify_entity_balance',{balance:pin(corrected),reason:'Independent review of March source correction.'},corrected,'sourceReviewer');
    await f.saveGroup('share_entity_balance',{certification:pin(cert),reason:'Release the new edition to the same reporting parent.'},cert,'source');
    const live=(await get(user,base+'/'+sealed.workbookId)).incoming.find(i=>i.payload?.balance?.sha256===corrected.sha256);
    assert.ok(live);assert.notEqual(live.payload.evidenceSha256,state.sourceDocument.sha256);
    const covered=await f.saveGroup('check_completeness',{reason:'Review the corrected subsidiary source.'},sealed);
    const aggregate=await f.saveGroup('aggregate_balances',{reason:'Include the corrected source.'},covered);
    const trial=await f.saveGroup('build_adjusted_group_trial',{reason:'Calculate current group results.'},aggregate);
    const current=await f.saveGroup('prepare_group_income_statement',{trial:pin(trial),reason:'Measure the effect of the real source correction.'},trial);
    assert.equal(current.result.statement.netIncomeCents,'28500');
    const original=await reproduce();assert.deepEqual(original,initial);
    await user.page.setViewportSize({width:390,height:844});const region=user.page.getByRole('region',{name:'Reproduced group close',exact:true});
    await region.getByText('Sealed account evidence',{exact:true}).click();await region.getByText('G-REV · Internal installation income',{exact:true}).click();
    assert.ok((await region.innerText()).includes(state.parentDocument.sha256));
    const dimensions=await region.evaluate(n=>({w:window.innerWidth,end:n.getBoundingClientRect().right}));assert.ok(dimensions.end<=dimensions.w+1,JSON.stringify(dimensions));
    return 'reproduced the sealed $4,300 in assets and $275 of income after a subsidiary correction changed current income to $285, opened the original evidence on a phone-width screen, and rejected a mismatched reference and an unrelated entity.';
  });
}
