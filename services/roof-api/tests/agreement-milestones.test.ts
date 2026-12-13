import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('replanned installments bind actual visit completion and returned deliveries can be corrected after termination',()=>roofSectionJourney(async j=>{
  await j.seed('P7GM','P7EC');
  await j.save('P7GM',{trigger:'Completed visit',visit:ref('P7EA'),previous:ref('P7GM'),source:'Monthly work evidence schedule amended'},'visitPlan');
  await j.reject('P7GN',{},/replacement plan/i);
  await j.reject('P7GN',{milestone:ref('visitPlan'),completion:ref('P7EC')},/full completion/i);
  await j.save('P7GM',{code:'By calendar'},'calendar');
  await j.save('P7GN',{milestone:ref('calendar')},'delivery');
  await j.reject('P7GM',{code:'By calendar',previous:ref('calendar'),source:'Unaccepted change'},/undelivered/i);
  await j.save('P7GO',{delivery:ref('delivery'),outcome:'Returned',owner:'Service desk',followUpOn:'2025-08-06'},'returned');
  await j.save('P7DZ',{endedOn:'2025-08-05'});
  await j.save('P7GN',{milestone:ref('calendar'),deliveredOn:'2025-08-06',replyOn:'2025-08-07',source:'Revised packet 53'},'resubmitted');
  await j.save('P7GO',{delivery:ref('resubmitted'),receivedOn:'2025-08-07',source:'Accepted controller response 53'},'accepted');
  await j.reject('P7GN',{milestone:ref('calendar'),source:'Third packet'},/only a returned evidence delivery/i);
}));

test('pending controller evidence survives agreement end and can close on a documented decision without billing',()=>roofSectionJourney(async j=>{
  await j.seed('P7GN');await j.save('P7DZ',{endedOn:'2025-08-10'});
  await j.reject('P7EI',{retiredOn:'2025-12-31'},/controller response|billing evidence/i);
  await j.save('P7GO',{outcome:'Returned',owner:'Dispatch',followUpOn:'2025-08-12'});
  await j.reject('P7EI',{retiredOn:'2025-12-31'},/controller response|billing evidence/i);
  await j.save('P7GO',{outcome:'Closed without billing',receivedOn:'2025-08-11',source:'Controller cancellation 12',findings:'Controller waived the disputed installment.'},'waived');
  await j.save('P7EI',{retiredOn:'2025-12-31'});
}));
