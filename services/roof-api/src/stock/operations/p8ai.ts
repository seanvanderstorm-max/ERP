import {date,field,type Definition} from './journal.js';
import {cursor} from './pick-report.js';
import {transitPage} from './transit-report.js';
export const actions:Definition[]=[{
  phase:'P8AI',action:'review_stock_in_transit',title:'Review stock still in transit',fields:[field('cutoff','Transit cutoff','date'),field('afterId','Continue after record (optional)','cursor')],
  async execute(env,d){
    const day=date(d.cutoff),after=cursor(d.afterId),report=await transitPage(env,day,after,100);
    return {status:'reviewed',data:{cutoff:day,afterId:after},result:{...report,summary:report.rows.length+' transfers with dispatched stock still in transit on this page.'}};
  }
}];
