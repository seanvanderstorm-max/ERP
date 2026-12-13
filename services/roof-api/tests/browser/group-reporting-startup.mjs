import assert from 'node:assert/strict';
import {groupDocument} from '../../dist/tests/helpers/fixture-group-doc.js';
import {act,choose,editionOption,otherScope} from './group-reporting-driver.mjs';

export async function verifyStartupClose({db,login}){
  const scope=await otherScope(db),preparer=await login('new-company-preparer',{scope});
  const reviewer=await login('new-company-reviewer',{scope});
  const providerRequests=[];
  for(const session of [preparer,reviewer])session.page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(/\/(?:quickbooks|intuit|xero|sage)(?:\/|$)/i.test(path))providerRequests.push(path);
  });
  async function openCurrent(session,id){
    await session.page.getByRole('button',{name:'Refresh reporting',exact:true}).click();
    await choose(session,id);
    const region=session.page.getByRole('region',{name:'Reporting workbook',exact:true});
    await region.getByText('Workbook history',{exact:false}).first().waitFor();
  }
  const periods=[
    {name:'March',start:'2026-03-01',end:'2026-03-31',total:'0',net:'0'},
    {name:'April',start:'2026-04-01',end:'2026-04-30',total:'37500',net:'37500'},
  ];
  for(const month of periods){
    const group=await act(preparer,'create_group',{title:'Independent day-one roofing · '+month.name,periodStart:month.start,periodEnd:month.end,
      reason:'Close one new Texas roofing company using its own business records.'});
    await act(preparer,'set_reporting_calendar',{periodLabel:month.name+' 2026',basis:'accrual',reason:'The company uses this calendar for its own report.'});
    const starting=month.total==='0';
    const data={legalName:'Independent Day One Texas Roofing',sourcePeriodStart:month.start,asOfOn:month.end,basis:'accrual',
      sourceReference:starting?'Founders’ day-one zero declaration':'Company cash receipt and internal month-end workpaper',
      evidenceKind:starting?'new_company_zero':'private_document'};
    if(!starting){
      for(const [code,label,classification] of [['BANK','Operating bank','asset'],['SERVICE','Roof inspection income','income']]){
        await act(preparer,'define_group_account',{code,label,classification,reason:'Record the first accounts for this new company.'});
        await act(preparer,'map_source_account',{entityId:scope.entityId,localCode:code,groupCode:code,reason:'Use the business’s own chart for the parent report.'});
      }
      data.rows=[{code:'BANK',label:'Operating bank',debitCents:'37500',creditCents:'0'},
        {code:'SERVICE',label:'First inspection income',debitCents:'0',creditCents:'37500'}];
      data.evidence=await groupDocument(db.pool,preparer.ctx,'first-roof-inspection','account,debit_cents,credit_cents\nBANK,37500,0\nSERVICE,0,37500');
      // The supporting job was created after sign-in. Reopen the regular workspace
      // to load it the same way a newly added real job enters this selector.
      await preparer.page.reload();
      await preparer.page.getByRole('navigation',{name:'Main navigation'}).getByRole('button',{name:'Group reporting',exact:true}).click();
      await choose(preparer,group.workbookId);
    }
    data.reason=starting?'Both founders confirmed the business had no activity at month end.':'Enter both sides of the first completed and paid roof inspection.';
    const balance=await act(preparer,'prepare_entity_balance',data,{extra:async(form,field)=>{
      if(starting&&field.key==='reason'){
        assert.equal(await form.getByRole('button',{name:'Add account line',exact:true}).count(),0);
        assert.equal(await form.getByRole('combobox',{name:'Supporting job',exact:true}).count(),0);
      }
      return false;
    }});
    assert.equal(balance.result.totalDebitCents,month.total);assert.equal(balance.result.totalCreditCents,month.total);
    assert.equal(balance.data.evidence?.sha256??null,data.evidence?.sha256??null);
    await openCurrent(reviewer,group.workbookId);
    const cert=await act(reviewer,'certify_entity_balance',{balance:editionOption(balance),reason:'Independently verified the business-owned opening documents.'});
    await openCurrent(preparer,group.workbookId);
    await act(preparer,'share_entity_balance',{certification:editionOption(cert),reason:'Use this certified parent-only edition for management.'});
    const covered=await act(preparer,'check_completeness',{reason:'This new company owns no subsidiaries.'});
    assert.equal(covered.result.expectedCount,1);assert.equal(covered.result.ready,true);
    await act(preparer,'aggregate_balances',{reason:'Prepare the single-company monthly groups.'});
    const trial=await act(preparer,'build_adjusted_group_trial',{reason:'Check the sole source and absence of group journals.'});
    assert.equal(trial.result.report.debitCents,month.total);assert.equal(trial.result.report.creditCents,month.total);
    assert.equal(trial.result.report.sourceEditions.length,1);
    const bs=await act(preparer,'prepare_group_balance_sheet',{trial:editionOption(trial),reason:'Verify monthly cash and equity.'});
    const income=await act(preparer,'prepare_group_income_statement',{trial:editionOption(trial),reason:'Verify monthly income on the same reporting trial.'});
    assert.equal(bs.result.statement.assetsCents,month.total);assert.equal(income.result.statement.netIncomeCents,month.net);
    const draft=await act(preparer,'prepare_group_close',{trial:editionOption(trial),balanceSheet:editionOption(bs),incomeStatement:editionOption(income),reason:'Prepare the company’s first reporting seasons for independent review.'});
    assert.deepEqual(draft.result.packet.ownership,[]);
    await openCurrent(reviewer,group.workbookId);
    const approved=await act(reviewer,'review_group_close',{prepared:editionOption(draft),decision:'approve',reason:'Approved the stand-alone reporting period and its original evidence.'});
    assert.notEqual(approved.actor,draft.actor);assert.equal(approved.result.netIncomeCents,month.net);
  }
  assert.deepEqual(providerRequests,[]);
}
