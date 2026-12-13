import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const choice={visit:f.later.id,disposition:'Callback',decidedOn:'2025-01-06',source:'Supervisor linked the recurring dormer leak'};
 await f.save('service_classification',choice);
 await f.save('service_classification',{visit:f.earlier.id,disposition:'New paid service',decidedOn:'2025-01-01',source:'Signed service authorization 41'});
 return {...f,choice};
}catch(e){await f.close();throw e;}}