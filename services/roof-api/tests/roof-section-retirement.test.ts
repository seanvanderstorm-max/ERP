import {test} from 'node:test';
import {roofSectionJourney,reference as ref} from './helpers/roof-section-journey.js';

test('a missed visit supports follow-up and a retired roof remains in the history of later jobs',()=>roofSectionJourney(async j=>{
  await j.seed('P7ED','P7DJ');
  await j.save('P7EE',{outcome:ref('P7ED')});
  await j.save('P7DZ',{endedOn:'2025-08-15'});
  await j.reject('P7EI',{},/follow-ups/i);
  await j.save('P7EF');
  await j.save('P7EI');
  await j.reject('P7DN',{},/retired|unavailable/i,409);
  await j.sharedJobHistory();
}));

test('a warranty remedy requires the latest decision and unresolved findings and claims prevent retirement',()=>roofSectionJourney(async j=>{
  await j.seed('P7DT','P7DP');
  await j.reject('P7EI',{},/corrective findings/i);
  await j.save('P7DQ');
  await j.save('P7DT',{decision:'Under review',respondedOn:'2025-05-15',source:'Updated status from manufacturer'},'holdResponse');
  await j.reject('P7DU',{},/current response/i);
  await j.reject('P7EI',{},/claim decisions/i);
  await j.save('P7DT',{decision:'Denied',respondedOn:'2025-05-20',source:'Final provider letter'},'denial');
  await j.reject('P7DU',{decision:ref('denial')},/authorized a remedy/i);
  await j.save('P7EI');
}));

test('retirement requires an agreement closing decision after the latest customer authorization',()=>roofSectionJourney(async j=>{
  await j.seed('P7DJ','P7DW');
  await j.reject('P7EI',{},/agreements/i);
  await j.save('P7DY');
  await j.reject('P7DZ',{endedOn:'2025-07-01'},/latest agreed authorization/i);
  await j.save('P7DZ',{endedOn:'2025-10-16'});
  await j.reject('P7DY',{},/renew/i);
  await j.reject('P7DW',{},/activated/i);
  await j.save('P7EI',{retiredOn:'2025-10-17'});
}));
