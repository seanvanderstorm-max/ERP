import {test} from 'node:test';
import {verifyProgramScale} from './helpers/roof-program-scale.js';
test('warranty queue reaches the dated registration obligation after 2,000 earlier sections',async()=>{
  await verifyProgramScale('warranty','P7FS','registration_due','2025-05-30','2025-05-29');
});
