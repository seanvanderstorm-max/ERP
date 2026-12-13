import {conflict} from '../count-journal.js';
import {scaled} from './balance.js';
import {pinnedOperation} from './common.js';
import {date,field,operation,pin,type Definition} from './journal.js';
import {transferReport} from './transit-report.js';
import {transfer} from './transfers.js';
export const actions:Definition[]=[{
  phase:'P8AO',action:'reconcile_stock_transfer',title:'Reconcile a transfer at cutoff',fields:[operation('transfer','Transfer request',transfer,'requested'),field('cutoff','Reconciliation cutoff','date')],
  async execute(env,d){
    const r=await pinnedOperation(env,d.transfer,transfer,'requested'),day=date(d.cutoff),report=await transferReport(env,r.recordId,day);
    if(!report)return conflict('Choose a cutoff on or after the transfer request.');
    if(scaled(report.dispatched)!==scaled(report.received)+scaled(report.returned)+scaled(report.lost)+scaled(report.inTransit))return conflict('The transfer quantities do not reconcile.');
    return {stockId:r.stockId,status:'reconciled',data:{transfer:pin(r),cutoff:day},result:{...report,rows:[report],cutoff:day,nextAfterId:null,financialEffect:'none',
      snapshotSources:report.events,summary:report.dispatched+' dispatched = '+report.received+' received + '+report.returned+' returned + '+report.lost+' lost + '+report.inTransit+' in transit.'}};
  }
}];
