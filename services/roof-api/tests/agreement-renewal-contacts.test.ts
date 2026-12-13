import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('renewal intent affects contact follow-up while signed renewal remains a separate authority',()=>roofSectionJourney(async j=>{
  await j.seed('P7GQ');
  await j.save('P7GR',{outcome:'Requests changes'},'requests');
  await j.reject('P7GQ',{contactedOn:'2025-11-02',source:'Another contact'},/cannot precede/i);
  await j.save('P7GQ',{contactedOn:'2025-11-04',replyOn:'2025-11-06',source:'Renewal revision contact'},'secondContact');
  await j.reject('P7GR',{source:'Response to the original request'},/latest contact/i);
  await j.save('P7GR',{contact:ref('secondContact'),decidedOn:'2025-11-05'},'intent');
  await j.reject('P7GQ',{contactedOn:'2025-11-06',source:'No further informal contact'},/already has a customer decision/i);
  await j.save('P7DY',{authorizedOn:'2025-11-07'});
  await j.reject('P7GP',{},/superseded/i);
  await j.save('P7GP',{version:ref('P7DY'),noticeOn:'2026-11-01'},'nextNotice');
}));
