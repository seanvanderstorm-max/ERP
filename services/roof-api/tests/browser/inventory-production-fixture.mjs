import {productionFixture} from '../../dist/tests/helpers/production-fixture.js';
import {operationPin} from './inventory-operation-driver.mjs';
export async function equipmentPlan(source,branchId){
  const native=await productionFixture(source.db);
  const plan=(await native.createPlan()).result.record;
  await native.approvePlan(plan.id);
  const choices=await source.get('/v1/branches/'+branchId+'/equipment/plans');
  if(choices.statusCode!==200)throw Error(choices.body);
  const effective=choices.json().items.find(r=>r.id===plan.id);
  if(!effective)throw Error('No approved native plan was visible for the test job.');
  return {plan:{id:effective.id,revision:effective.revision,sha256:effective.sha256},job:{id:native.job.id,revision:native.job.revision},native};
}
export async function seedBooking(source,equipment,plan,start='2026-10-20T13:00:00Z',end='2026-10-20T17:00:00Z'){
  return source.save('request_equipment_booking',{equipment:operationPin(equipment),plan,start,end,sourceReference:'Native crew assignment requested the tracked lift.'});
}

