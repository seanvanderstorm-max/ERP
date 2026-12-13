import {equipmentPayables} from './equipment-payable-fixture.js';
import {opPin as p} from './warehouse-job-stock.js';
import type {warehouse} from './warehouse.js';
export async function prepaidFixture(f:Awaited<ReturnType<typeof warehouse>>){
  const payables=await equipmentPayables(f),bill=await payables.bill('1200000','PREPAID-ANNUAL-SERVICE'),day=payables.native.sourceData.accountingDate;
  const from=day.slice(0,4)+'-01-01',through=day.slice(0,4)+'-12-31';
  const data={billLine:bill,service:'Annual inspection subscription',from,through,principalCents:'1200000',evidence:'Signed twelve-month supplier agreement and reviewed invoice.'};
  const source=await f.save('declare_prepaid_expense',data,'reviewer');
  const expense=(month:number)=>{
    const dt=new Date(from+'T00:00:00Z');dt.setUTCMonth(month);dt.setUTCDate(0);
    return {schedule:p(source),policy:'equal_calendar_months',periodEnd:dt.toISOString().slice(0,10),effectiveDate:day,evidence:'Coverage and controller policy for period '+month};
  };
  const release=(month:number)=>f.save('allocate_prepaid_period',expense(month),'reviewer');
  return {payables,bill,source,day,from,through,data,expense,release};
}
