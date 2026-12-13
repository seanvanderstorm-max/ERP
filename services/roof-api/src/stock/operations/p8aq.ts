import {bad,id,positive} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {fetchPurchase,purchasingAccess} from '../../purchasing/service.js';
import {conflict} from '../count-journal.js';
import {oneOf,pinnedOperation} from './common.js';
import {field,notFound,operation,pin,reference,type Definition} from './journal.js';
import {due} from './reservations.js';
const record='set_supplier_lead_time',choices=['calendar_days','weekdays'],access=['purchasing:read','jobs:read','estimates:read','inspections:read','properties:read','customers:read'];
export const actions:Definition[]=[{
  phase:'P8AQ',action:record,title:'Record a supplier lead time',access,fields:[field('vendor','Supplier','vendor'),field('days','Lead time in days','integer'),
    {...field('calendar','Supplier calendar','select'),choices},field('evidence','Supplier terms reference','text')],
  async execute(env,d){
    exact(d.vendor,['id','revision']);purchasingAccess(env.ctx);
    const v=await fetchPurchase(env.c,env.ctx,id(d.vendor.id),'vendor',true);if(v.branchId!==env.branchId)return notFound();
    if(!positive(d.vendor.revision)||v.revision!==d.vendor.revision||v.data.state!=='active'&&v.state!=='active')return conflict('Select an active current supplier edition.');
    if(!Number.isSafeInteger(d.days)||d.days<0||d.days>366)return bad('Choose a lead time from zero through 366 days.');
    const calendar=oneOf(d.calendar,choices);
    return {status:'recorded',data:{vendor:{id:v.id,revision:v.revision},days:d.days,calendar,evidence:reference(d.evidence)},
      result:{vendorId:v.id,vendorName:v.data.name,days:d.days,calendar,summary:String(d.days)+' '+calendar.replaceAll('_',' ')+' lead time for '+v.data.name+'.'}};
  }
},{
  phase:'P8AQ',action:'estimate_supplier_arrival',title:'Calculate expected supplier arrival',access,fields:[operation('terms','Supplier lead time',record,'recorded'),field('orderDate','Order date','date')],
  async execute(env,d){
    const t=await pinnedOperation(env,d.terms,record,'recorded'),orderDate=due(d.orderDate),dt=new Date(orderDate+'T12:00:00.000Z');
    let left=t.result.days;
    while(left>0){dt.setUTCDate(dt.getUTCDate()+1);if(t.result.calendar==='calendar_days'||![0,6].includes(dt.getUTCDay()))left--;}
    const expectedArrival=dt.toISOString().slice(0,10);
    return {status:'estimated',data:{terms:pin(t),orderDate},result:{vendorId:t.result.vendorId,days:t.result.days,calendar:t.result.calendar,expectedArrival,summary:'Expected supplier arrival '+expectedArrival+'.'}};
  }
}];
