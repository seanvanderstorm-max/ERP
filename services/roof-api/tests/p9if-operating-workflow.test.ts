import assert from 'node:assert/strict';
import test from 'node:test';
import {setupDatabase} from './helpers/database.js';
import {warehouseFrom} from './helpers/warehouse.js';
import {branchAId,branchBId} from './helpers/principals.js';
import {firstCrewWeek,crewDay} from '../src/company-start/crew-week.js';import {productionFixture} from './helpers/production-fixture.js';
test('P9IF first-week coverage respects overlapping reservations and local dates',async()=>{const db=await setupDatabase();try{const f=await productionFixture(db);const w=await firstCrewWeek(db.pool,f.writer,String(f.job.branchId),'2026-10-26');assert.ok(w.days[0]!.freeMinutes>0);assert.equal(w.days[6]!.freeMinutes,0);
 const time=(h:string)=>'2026-01-05T'+h+':00:00Z',crew={capacity:2,availability:[{start:time('09'),end:time('11')}]};assert.equal(crewDay(crew,[{capacity:1,intervals:[{start:time('09'),end:time('10')}]}],Date.parse(time('08')),Date.parse(time('12'))).availableCapacityMinutes,180);
 }finally{await db.close();}});