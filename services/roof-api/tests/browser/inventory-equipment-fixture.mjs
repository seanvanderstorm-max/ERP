import {operationPin} from './inventory-operation-driver.mjs';
export function equipmentInput(source,overrides={}){
  return {tag:'LIFT-17',serial:'FW-88017',name:'Towable lift',ownership:'owned',ownerReference:'Owned from supplier invoice 17141',custodianId:source.reviewer.subject,location:'Fort Worth yard',at:'2026-01-02T08:00:00-06:00',...overrides};
}
export async function seedEquipment(source,values={}){
  return source.save('register_equipment',equipmentInput(source,values));
}
export async function returnedEquipment(source,asset){
  const checked=await source.save('transfer_equipment_custody',{equipment:operationPin(asset),holderId:source.counter.subject,location:'Field trailer',
    at:'2026-01-03T09:00:00-06:00',sourceReference:'Verified departing custodian.'});
  return source.save('inspect_equipment_return',{equipment:operationPin(checked),holderId:source.reviewer.subject,location:'Fort Worth yard',
    at:'2026-01-03T16:00:00-06:00',condition:'ready',report:'Verified return on tool log',notes:'Returned to the yard in serviceable condition.'},'reviewer');
}

