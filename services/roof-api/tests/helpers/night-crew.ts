import type {Pool} from 'pg';
import {productionFixture} from './production-fixture.js';
export async function nightCrew(db:{pool:Pool;owner:Pool}){
 const f=await productionFixture(db);
 // 10 pm to 2 am in Texas, entirely on the following UTC date.
 const plan=(await f.createPlan({...f.planData,intervals:[{start:'2026-10-21T03:00:00.000Z',end:'2026-10-21T07:00:00.000Z'}]})).result.record;
 await f.approvePlan(plan.id);
 return {f,plan};
}
