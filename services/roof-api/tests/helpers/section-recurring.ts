import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const version=await f.seed('P7DW'),rule=await f.save('visit_cadence',{version,firstDue:'2025-05-01',scope:'Drain service',source:'Service calendar appendix A'});
 await f.save('visit_due',{version,dueOn:'2025-05-01',owner:'Service lead',scope:'Drain service'});
 return {...f,rule};
}catch(e){await f.close();throw e;}}