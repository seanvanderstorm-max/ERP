import {test} from 'node:test';
import {verifyProgramScale} from './helpers/roof-program-scale.js';
test('agreement queue reaches the dated milestone obligation after 2,000 earlier sections',async()=>{
  await verifyProgramScale('agreements','P7GM','milestone_evidence_due','2025-08-01','2025-07-31');
});
