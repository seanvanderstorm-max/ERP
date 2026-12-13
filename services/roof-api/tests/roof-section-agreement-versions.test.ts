import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('authorized agreement versions govern their own dates and cannot overwrite an existing visit',()=>roofSectionJourney(async j=>{
  await j.seed('P7DW');
  await j.save('P7EA',{},'firstVisit');
  await j.reject('P7DX',{},/outstanding visit/i);
  await j.save('P7EB',{visit:ref('firstVisit'),dueOn:'2025-05-16'});
  await j.save('P7DX');
  await j.reject('P7EA',{},/version that covers/i);
  await j.save('P7EA',{version:ref('P7DX')},'summerVisit');
  await j.save('P7DY');
  await j.save('P7EA',{version:ref('P7DX'),dueOn:'2025-10-03'},'autumnVisit');
  await j.reject('P7EA',{version:ref('P7DX'),dueOn:'2026-01-12'},/version that covers/i);
  await j.save('P7EA',{version:ref('P7DY'),dueOn:'2026-01-12'},'renewedVisit');
  await j.reject('P7DZ',{endedOn:'2025-11-10'},/scheduled visits/i);
}));
