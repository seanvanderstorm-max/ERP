import type {Pool} from 'pg';
import {productionFixture} from './production-fixture.js';
import {materialReceiptCommand} from '../../src/material-receipts/service.js';
export async function correctedBookingMaterial(db:{pool:Pool;owner:Pool}){
 const f=await productionFixture(db),plan=(await f.createPlan()).result.record;
 await f.approvePlan(plan.id);
 const correct=async()=>{
   await materialReceiptCommand(db.pool,f.writer,'revise',{reason:'Correct physical count'},'revise-count',f.physical.id,3);
   await materialReceiptCommand(db.pool,f.writer,'update',{data:{...f.data,lines:f.data.lines.map(row=>({...row,received:'2'}))}},'correct-count',f.physical.id,4);
   await f.accept(f.physical.id,5,'review-corrected-count');
 };
 return {f,plan,correct};
}
