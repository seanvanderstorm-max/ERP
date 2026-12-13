import {test} from 'node:test';
import {roofSectionJourney} from './helpers/roof-section-journey.js';

test('an inaccessible section may receive a future inspection date without inventing an inspected condition',()=>roofSectionJourney(async j=>{
  await j.save('P7DN',{extent:'Inaccessible',limitations:'Owner denied access',observations:'No on-roof observations'});
  await j.reject('P7DO',{},/inspected area/i);
  await j.reject('P7EH',{},/inaccessible/i);
  await j.save('P7EH',{condition:'Unknown'});
}));
