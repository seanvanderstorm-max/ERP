import test from 'node:test';
import assert from 'node:assert/strict';
import {scenario} from './helpers/section-inspectionvisits.js';
test('P9GS Carry inspected coverage and evidence requirements into the service visit',async()=>{const f=await scenario();try{
 const r=await f.report('inspectionvisits','2025-12-01');assert.match(r.items[0].label,/TEST-W17.*Photograph/);
 assert.equal((await f.report('inspections','2025-12-01')).items[0].date,'2025-10-31');
 const inspection=await f.save('section_inspection',{method:'On-roof visual',extent:'Fully inspected',inspector:'Jordan',inspectedOn:'2025-10-31',observations:'Drain and flashing checked'});
 await f.save('inspection_visit_proof',{brief:f.brief.id,inspection:inspection.id,evidence:'Inspection photos 21'});
 assert.equal((await f.report('inspections','2025-12-01')).total,0);
 assert.equal((await f.report('inspections','2025-12-31')).items[0].date,'2025-12-30');
}finally{await f.close();}});