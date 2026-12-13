import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const coverage=await f.seed('P7DR'),terms=await f.save('inspection_interval',{coverage,anchor:'2025-09-01',days:60,evidence:'Photograph drain and flashing',source:'Warranty appendix C'});
 const brief=await f.save('inspection_visit_brief',{terms:terms.id,visit:f.later.id,cycle:1,assignedOn:'2025-10-02',owner:'Jordan'});
 return {...f,terms,brief};
}catch(e){await f.close();throw e;}}