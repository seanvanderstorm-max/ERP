import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import type {RequestContext} from '../../src/auth/context.js';
import {writeGroup} from '../../src/group-reporting/service.js';
import type {V} from '../../src/group-reporting/model.js';
import {groupDocument} from './fixture-group-doc.js';

type Balance={code:string;label:string;classification:string;debitCents:string;creditCents:string};
type Period={month:string;balances:Balance[]};
const edition=(event:V)=>({id:event.workbookId,revision:event.revision,sha256:event.sha256});

/** Build a full stand-alone source close through the normal group-reporting commands. */
export async function createBudgetActualSeal(db:{pool:Pool},preparer:RequestContext,reviewer:RequestContext,{month,balances}:Period){
  assert.match(month,/^\d{4}-(?:0[1-9]|1[012])$/);
  assert.equal(preparer.entityId,reviewer.entityId);
  assert.equal(preparer.tenantId,reviewer.tenantId);
  assert.notEqual(preparer.subject,reviewer.subject);
  const [year,m]=month.split('-').map(Number) as [number,number];
  const start=month+'-01',end=new Date(Date.UTC(year,m,0)).toISOString().slice(0,10);
  let head:V|null=null;
  async function record(action:string,data:V,ctx=preparer){
    const command={action,data,...(head?{workbook:edition(head)}:{})};
    const reply=await writeGroup(db.pool,ctx,command,randomUUID());
    assert.equal(reply.replayed,false);
    return head=reply.event;
  }
  const group=await record('create_group',{title:'Sole company actuals '+month,periodStart:start,periodEnd:end,
    reason:'Record the operating company’s complete monthly financial results.'});
  await record('set_reporting_calendar',{periodLabel:month,basis:'accrual',reason:'Report one complete calendar month on an accrual basis.'});
  const rows=balances.map(({code,label,debitCents,creditCents})=>({code,label,debitCents,creditCents}));
  const hasBalances=balances.length>0;
  for(const {code,label,classification} of balances){
    await record('define_group_account',{code,label,classification,reason:'Use the company’s reviewed chart for the month.'});
    await record('map_source_account',{entityId:preparer.entityId,localCode:code,groupCode:code,reason:'Map the source account to the same reporting code.'});
  }
  const evidence=hasBalances?await groupDocument(db.pool,preparer,'roof-month-'+month,
    ['code,debit_cents,credit_cents',...rows.map(r=>[r.code,r.debitCents,r.creditCents].join(','))].join('\n')):null;
  const balance=await record('prepare_entity_balance',{legalName:'Texas single roofing entity',sourcePeriodStart:start,asOfOn:end,basis:'accrual',
    sourceReference:'Sole entity close workpaper '+month,evidenceKind:hasBalances?'private_document':'new_company_zero',evidence,rows,
    reason:hasBalances?'Tie every entered account to the monthly company trial balance.':'Independently attest the new company had no activity.'});
  const certification=await record('certify_entity_balance',{balance:edition(balance),reason:'Independently verified the company evidence.'},reviewer);
  await record('share_entity_balance',{certification:edition(certification),reason:'Release the reviewed edition for the company report.'});
  const completeness=await record('check_completeness',{reason:'Confirm this report covers only the operating company.'});
  assert.equal(completeness.result.expectedCount,1);
  assert.equal(completeness.result.ready,true);
  await record('aggregate_balances',{reason:'Add the sole set of independently reviewed balances.'});
  const trial=await record('build_adjusted_group_trial',{reason:'Inspect adjusted company totals before statements.'});
  const bs=await record('prepare_group_balance_sheet',{trial:edition(trial),reason:'Verify the balance sheet equation.'});
  const pl=await record('prepare_group_income_statement',{trial:edition(trial),reason:'Review supported monthly operating income.'});
  const close=await record('prepare_group_close',{trial:edition(trial),balanceSheet:edition(bs),incomeStatement:edition(pl),
    reason:'Retain the stand-alone company statements for independent review.'});
  const reviewed=await record('review_group_close',{prepared:edition(close),decision:'approve',reason:'Confirm the exact statements independently.'},reviewer);
  const seal=await record('seal_group_close',{approval:edition(reviewed),reason:'Seal the approved monthly company results.'},reviewer);
  return {group,seal,groupPin:edition(seal),month,rows};
}
