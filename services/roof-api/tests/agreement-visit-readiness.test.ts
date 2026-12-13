import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('readiness requires the current booking, current affirmative access and resolution of all site issues',()=>roofSectionJourney(async j=>{
  await j.seed('P7GT');await j.save('P7GW');await j.save('P7GU');
  await j.reject('P7GW',{},/resolve all visit exceptions/i);
  await j.save('P7GV');await j.save('P7GW',{source:'Rechecked certificate and readiness'},'secondReview');
  await j.save('P7GT',{outcome:'Denied',followUpOn:'2025-07-31',source:'Site withdrew access'},'denial');
  await j.reject('P7GW',{},/current affirmative/i);
  await j.reject('P7GW',{confirmation:ref('denial')},/current affirmative/i);
  await j.save('P7EB');await j.reject('P7GS',{},/current booking/i);
  await j.save('P7GS',{booking:ref('P7EB'),source:'New site access plan'},'newPlan');
  await j.save('P7GT',{plan:ref('newPlan'),source:'New access approval'},'newReply');
  await j.save('P7GW',{confirmation:ref('newReply')},'ready');
  await j.seed('P7DM');await j.save('P7EC',{completedOn:'2025-08-05'});await j.reject('P7GW',{confirmation:ref('newReply')},/current affirmative/i);
}));

test('an assigned site exception remains actionable after visit closure and agreement end',()=>roofSectionJourney(async j=>{
  await j.seed('P7GU');await j.reject('P7GV',{outcome:'Visit closed without further action'},/record the actual completed or missed/i);
  await j.save('P7ED');await j.save('P7DZ',{endedOn:'2025-08-05'});
  await j.reject('P7EI',{retiredOn:'2025-12-31'},/visit exceptions/i);
  await j.save('P7GV',{outcome:'Visit closed without further action',resolvedOn:'2025-08-06',source:'Customer declined the replacement visit',resolution:'Facilities will manage site access internally.'});
  await j.save('P7EI',{retiredOn:'2025-12-31'});
}));
