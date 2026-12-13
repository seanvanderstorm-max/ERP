import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition} from './journal.js';
import {jobSource} from './p8n.js';
import {due,ensureCommitmentDate,jobAccess} from './reservations.js';
const action='reserve_seasonal_stock';
export const actions:Definition[]=[{
  phase:'P8AR',action,title:'Protect seasonal stock for committed work',access:jobAccess,fields:[operation('opening','Seasonal stock bin','establish_opening_stock','opened'),field('jobId','Committed job','job'),
    field('quantity','Protected quantity','decimal'),field('effectiveDate','First protected date','date'),field('expiresOn','Last protected date','date'),field('evidence','Seasonal work reference','text')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),job=await jobSource(env,d.jobId),q=positiveAmount(d.quantity),day=date(d.effectiveDate),expires=due(d.expiresOn),evidence=reference(d.evidence);
    if(expires<day)return conflict('The protection end date cannot precede its start.');
    await ensureCommitmentDate(env,o.stockId,day);
    const a=await availability(env,o.stockId,day);if(scaled(q)>scaled(a.available))return conflict('This seasonal reserve exceeds uncommitted usable stock.');
    const identity=proposalHash([o.stockId,job.id,stockTextKey(evidence)]);await unused(env,action,identity);
    return {stockId:o.stockId,status:'protected',data:{opening:pin(o),jobId:{id:job.id,revision:job.revision},quantity:q,effectiveDate:day,expiresOn:expires,evidence},
      result:{identity,jobId:job.id,jobNumber:job.number,commitmentChange:q,expiresOn:expires,effectiveDate:day,baseQuantity:q,baseUnit:o.result.baseUnit,available:decimal(scaled(a.available)-scaled(q)),
        summary:'Protected '+q+' '+o.result.baseUnit+' for '+job.number+' through '+expires+'.'}};
  }
}];
