import {conflict} from '../count-journal.js';
import {positiveAmount,scaled,decimal} from './balance.js';
import {field,reason,type Definition} from './journal.js';
import {pickFields,preparePick} from './picking.js';
import {jobAccess} from './reservations.js';
const action='record_short_pick';
export const actions:Definition[]=[{
  phase:'P8AB',action,title:'Record a short pick',access:jobAccess,fields:[...pickFields,field('requested','Requested pick quantity','decimal'),field('reason','Shortage reason','textarea')],
  async execute(env,d){
    const requested=positiveAmount(d.requested),q=d.quantity;
    if(typeof q!=='string'||scaled(q)>=scaled(requested))return conflict('A short pick must be less than the requested amount.');
    const changed=await preparePick(env,d,action,null,requested);
    return {...changed,data:{...changed.data,requested,reason:reason(d.reason)},result:{...changed.result,
      uncovered:decimal(scaled(requested)-scaled(q)),summary:'Picked '+q+' of '+requested+'. '+decimal(scaled(requested)-scaled(q))+' still require supply.'}};
  }
}];
