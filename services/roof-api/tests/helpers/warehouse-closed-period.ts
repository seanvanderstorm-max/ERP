import type {warehouse} from './warehouse.js';
import {supplierStockFixture} from './warehouse-value-finance.js';
import {financeCommand} from '../../src/finance/service.js';

export async function closedStockFixture(f:Awaited<ReturnType<typeof warehouse>>){
  const now=new Date(),end=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),0)).toISOString().slice(0,10),start=end.slice(0,7)+'-01';
  const s=await supplierStockFixture(f,false,end),n=s.native,period={...n.periodData(n.foundation.profile),startsOn:start,endsOn:end};
  const added=(await n.createFinance('period',period,'previous-month')).result.record;
  await n.acceptFinance(added.id);
  const open=await n.getFinance(added.id),closed={...period,requestedState:'closed',transitionReason:'Controller approved the previous month close',reconciliationDeclaration:'Independent trial balance and warehouse evidence reconciled for synthetic close.'};
  const draft=await financeCommand(f.db.pool,n.writer,'revise',{reason:'Prepare an independently approved financial close'},'close-prior-revise',added.id,open.revision);
  const edit=await financeCommand(f.db.pool,n.writer,'update',{data:closed},'close-prior-update',added.id,draft.result.record.revision);
  await n.acceptFinance(added.id,edit.result.record.revision,'confirm-prior-close');
  return {...s,end,day:s.document.data.accountingDate};
}
