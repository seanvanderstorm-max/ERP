import {operationPin} from './inventory-operation-driver.mjs';
import {seedEquipment,returnedEquipment} from './inventory-equipment-fixture.mjs';
export async function internalEquipmentCost(source,job,hourlyCents='2500',hours='4'){
  const asset=await seedEquipment(source);
  const proposal=await source.save('propose_equipment_hourly_rate',{equipment:operationPin(asset),hourlyCents,from:'2026-01-01',through:'2026-12-31',timeZone:'America/Chicago',evidence:'Controller rate policy and Texas business date.'});
  const rate=await source.save('approve_equipment_hourly_rate',{proposal:operationPin(proposal),review:'Approved hourly rate independently.'},'reviewer');
  const returned=await returnedEquipment(source,asset);
  const usage=await source.save('record_equipment_meter_usage',{equipment:operationPin(returned),returned:operationPin(returned),opening:'0',closing:hours,evidence:'Photographed meter at departure and return.'});
  const data={rate:operationPin(rate),usage:operationPin(usage),jobId:job,hours,evidence:'Measured hours assigned to an actual roofing job.'};
  return {rate,usage,data,returned,asset};
}
