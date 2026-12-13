import type {warehouse} from './warehouse.js';
import {equipmentPayables} from './equipment-payable-fixture.js';
import {opPin} from './warehouse-job-stock.js';
export async function fixedAssetFixture(f:Awaited<ReturnType<typeof warehouse>>,principalCents='1200000',deliveryCents='0',tag='LIFT-01'){
  const native=await equipmentPayables(f),acquiredOn='2025-01-01';
  const equipment=await f.save('register_equipment',{tag,serial:tag+'-SER',name:'Company lift '+tag,ownership:'owned',ownerReference:'Purchase '+tag,custodianId:f.reviewer.subject,location:'Fort Worth yard',at:'2025-01-01T10:00:00Z'});
  const principal=await native.bill(principalCents,tag+'-PURCHASE'),acquisition=await f.save('record_asset_acquisition',{equipment:opPin(equipment),acquiredOn,billLine:principal,description:'Lift '+tag,taxTreatment:'exclude_tax',evidence:'Title and accepted acquisition invoice.'});
  const component=deliveryCents==='0'?null:await f.save('add_asset_acquisition_cost',{acquisition:opPin(acquisition),componentType:'delivery',billLine:await native.bill(deliveryCents,tag+'-DELIVERY'),description:'Crated lift delivery',taxTreatment:'exclude_tax',evidence:'Supported delivery to site.'});
  const capitalPolicy=()=>f.save('define_asset_capital_policy',{reference:'Company equipment policy',version:'1',thresholdCents:'250000',effectiveDate:'2025-01-01',evidence:'Approved controller policy.'},'reviewer');
  const classify=async()=>f.save('decide_asset_classification',{acquisition:opPin(acquisition),policy:opPin(await capitalPolicy()),decision:BigInt(principalCents)+BigInt(deliveryCents)>=250000n?'capitalize':'expense',reason:'Applied supplied company threshold to supported costs.'},'reviewer');
  const book=async()=>f.save('create_asset_book_schedule',{classification:opPin(await classify()),inService:'2025-01-01',residualCents:'0',months:12,convention:'month_of_service',evidence:'Commissioning and book policy.'},'reviewer');
  return {native,equipment,acquisition,principal,component,acquiredOn,capitalPolicy,classify,book};
}
