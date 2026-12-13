import test from 'node:test';
import assert from 'node:assert/strict';
import {sectionWorkflow} from './helpers/operating-section.js';
test('P9GP return visit identifies the original ticket and rejects a self-link',async()=>{
 const f=await sectionWorkflow();try{
  const rows=(await f.report('repeat','2025-12-01')).items;assert.equal(rows.length,1);assert.match(rows[0].label,/follows/);assert.equal(rows[0].source,'Dispatch notes connect the leak visits');
  const e=await f.save('repeat_service',{...f.repeat.values,earlier:f.later.id,returned:f.later.id},400);assert.match(e.message??JSON.stringify(e),/distinct service/);
 }finally{await f.close();}
});