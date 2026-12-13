import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('rebooking moves an obligation, protects its revised date from duplicate booking and preserves the completed visit',()=>roofSectionJourney(async j=>{
  await j.seed('P7EA','P7DM');
  await j.save('P7EB');
  await j.reject('P7EA',{dueOn:'2025-08-05'},/same scope/i);
  await j.save('P7EA',{dueOn:'2025-09-01'},'secondVisit');
  await j.reject('P7EB',{visit:ref('secondVisit'),dueOn:'2025-08-05'},/same scope/i);
  await j.reject('P7ED',{decidedOn:'2025-08-02'},/not occurred/i);
  await j.save('P7EC',{completedOn:'2025-08-05'});
  await j.reject('P7ED',{},/final disposition/i);
  await j.reject('P7DX',{},/completed under the prior terms/i);
}));
