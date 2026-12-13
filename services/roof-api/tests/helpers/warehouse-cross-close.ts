import type {warehouse} from './warehouse.js';
import {opPin as pin} from './warehouse-job-stock.js';
import {warehouseServiceProfit} from './warehouse-service-profit.js';
export async function crossClose(f:Awaited<ReturnType<typeof warehouse>>){
  const s=await warehouseServiceProfit(f),cutoff=s.cutoff,header={jobId:s.job,ticket:s.ticket};
  const serviceReview=()=>f.save('review_service_profitability',{...header,cutoff,review:'Reviewed the warranty service activity.'},'reviewer');
  await serviceReview();
  await f.save('attribute_service_inventory_cost',{...header,handoff:pin(s.inventory),serviceCost:null,evidence:'Flashing consumed for the service ticket.'},'reviewer');
  const attributed=await f.save('attribute_service_equipment_cost',{...header,handoff:pin(s.equipment),equipmentLine:s.equipmentLine,serviceCost:s.serviceCost,evidence:'Accepted vehicle cost.'},'reviewer');
  const service=await serviceReview();
  const billLine=await s.payables.bill('120000','PREPAID-CLOSE'),accountingDay=s.payables.native.sourceData.accountingDate;
  const at=new Date(accountingDay+'T00:00:00Z'),relativeMonth=(offset:number,day:number)=>new Date(Date.UTC(at.getUTCFullYear(),at.getUTCMonth()+offset,day)).toISOString().slice(0,10);
  const schedule=await f.save('declare_prepaid_expense',{billLine,service:'Annual operator subscription',from:relativeMonth(-1,1),through:relativeMonth(11,0),principalCents:'120000',evidence:'Reviewed source and agreement.'},'reviewer');
  await f.save('allocate_prepaid_period',{schedule:pin(schedule),policy:'equal_calendar_months',periodEnd:relativeMonth(0,0),effectiveDate:accountingDay,evidence:'Controller allocation for the first covered month.'},'reviewer');
  async function observeStock(amount:string,reference:string,day=cutoff){
    const observed=await f.save('observe_stock_gl_control',{cutoff:day,account:'1200 Inventory',amountCents:amount,reference,scope:'Declared branch inventory in USD.'});
    return f.save('reconcile_stock_gl_control',{control:pin(observed),review:'Compared the independently supplied inventory control.'},'reviewer');
  }
  const stock=await observeStock('10100','Stock balance A'),po=await f.save('observe_prepaid_control',{cutoff,account:'1300 Prepaid',controlCents:'111000',reference:'Prepaid control A',scope:'All branch prepaid schedules in USD.'});
  const prepaid=await f.save('reconcile_prepaid_control',{control:pin(po),review:'Ten dollars outstanding on the control.'},'reviewer');
  return {cutoff,stock,prepaid,service,attributed,header,observeStock,serviceReview,correction:()=>observeStock('9600','Revised stock balance B')};
}
