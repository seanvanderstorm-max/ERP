import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,pin} from './group-reporting-driver.mjs';
import {withGroups} from './group-reporting-seed.mjs';
import {verifyBankReversal} from './group-reporting-reversal.mjs';
import {verifyEarlierOverviewSuites} from './group-reporting-legacy-overview.mjs';
export async function verify(harness){
  return withGroups(harness,'S',async({user,f,state})=>{
    const result=await act(user,'build_adjusted_group_trial',{reason:'Review distinct entity, elimination and group adjustment columns.'}),r=result.result.report;
    assert.equal(r.controls.source.debitCents,'2450000');assert.equal(r.controls.elimination.debitCents,'2000000');assert.equal(r.controls.adjustment.debitCents,'2500');
    assert.equal(r.debitCents,'452500');assert.equal(r.creditCents,'452500');
    const table=user.page.getByRole('table',{name:'Adjusted balances by group account',exact:true});
    const cost=table.getByRole('row').filter({hasText:'External job costs'});await cost.waitFor();
    assert.match(await cost.innerText(),/200\.00/);assert.match(await cost.innerText(),/25\.00/);assert.match(await cost.innerText(),/225\.00/);
    const common={reference:'IC-10000',sourceReference:'WIRE-1000',settledOn:'2026-03-20',amountCents:'100000',reason:'Both controllers verified the partial settlement.'};
    async function settle(ctx,who,head,peerEntityId,side){
      const evidence=await groupDocument(f.db.pool,ctx,'wire-'+side,'side,amount_cents\n'+side+',100000');
      return f.saveGroup('record_settlement',{...common,evidence,peerEntityId,side},head,who);
    }
    const parent=await settle(f.admin,'admin',result,f.source.entityId,'seller');
    const subsidiary=await settle(f.source,'source',state.source,f.admin.entityId,'buyer');
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    await act(user,'build_adjusted_group_trial',{reason:'Attempt the trial with stale gross due-to and due-from in both books.'},{status:409});
    async function corrected(ctx,who,reviewer,head,previous,changes){
      const rows=previous.data.rows.map(r=>({...r,...changes[r.code]}));
      const evidence=await groupDocument(f.db.pool,ctx,'paid-trial-'+who,['code,debit,credit',...rows.map(r=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n'));
      const draft=await f.saveGroup('prepare_entity_balance',{...previous.data,rows,evidence,sourceReference:'Reissued-'+who,reason:'Reflect the posted $1,000 transfer and residual obligation.'},head,who);
      const cert=await f.saveGroup('certify_entity_balance',{balance:pin(draft),reason:'Matched the corrected balances to the source.'},draft,reviewer);
      return f.saveGroup('share_entity_balance',{certification:pin(cert),reason:'Release the reconciled partial payment basis.'},cert,who);
    }
    const share=await corrected(f.admin,'admin','reviewer',parent,state.parentBalance,{'P-BANK':{debitCents:'350000'},'P-AR':{debitCents:'900000'}});
    await corrected(f.source,'source','sourceReviewer',subsidiary,state.sourceBalance,{'S-BANK':{debitCents:'80000'},'S-AP':{creditCents:'900000'}});
    const check=await f.saveGroup('check_completeness',{reason:'Check the two new trial balances.'},share);
    await f.saveGroup('aggregate_balances',{reason:'Reaggregate both corrected releases.'},check);
    await user.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    const updated=(await act(user,'build_adjusted_group_trial',{reason:'Verify residual balances and separately eliminate the entire service.'})).result.report;
    const account=code=>updated.rows.find(row=>row.code===code);
    assert.equal(account('G-AR').eliminationCreditCents,'900000');assert.equal(account('G-REV').eliminationDebitCents,'1000000');
    assert.equal(account('CASH').debitCents,'430000');assert.equal(updated.debitCents,'452500');
    await verifyBankReversal(f,user);
    const overview=user.page.getByRole('button',{name:'RoofUs dashboard',exact:true});
    for(const [label,heading] of [['Open cash forecast','Cash forecast'],['Open group reporting','Group reporting']]){
      await overview.click();
      await user.page.getByRole('region',{name:'Readiness',exact:true}).getByText('Production ledger approval',{exact:true}).waitFor();
      const panel=user.page.getByLabel('Fresh-start finance setup',{exact:true});
      if(!await panel.evaluate(el=>el.open))await panel.getByText('Start fresh in RoofUs',{exact:true}).click();
      await panel.getByRole('button',{name:label,exact:true}).click();
      await user.page.getByRole('heading',{name:heading,exact:true,level:1}).waitFor();
      if(heading==='Cash forecast')await user.page.getByRole('region',{name:'Cash forecast planning',exact:true}).waitFor();
      else await user.page.getByRole('button',{name:'New group',exact:true}).waitFor();
    }
    const restricted=await harness.login('operations-only-startup',{open:false,grants:user.ctx.grants.filter(g=>!g.startsWith('finance:'))});
    await restricted.page.getByRole('heading',{name:'Your workspace',level:1,exact:true}).waitFor();
    const unavailable=restricted.page.getByLabel('Fresh-start finance setup',{exact:true});
    assert.equal(await unavailable.count(),0);
    for(const label of ['Open cash forecast','Open group reporting'])assert.equal(await unavailable.getByRole('button',{name:label,exact:true}).count(),0);
    await verifyEarlierOverviewSuites();
    return 'balanced the $4,525 trial, blocked stale source books after bank and work-order corrections, and opened the cash forecast and group reporting directly from the new-company Overview while respecting finance permissions.';
  });
}
