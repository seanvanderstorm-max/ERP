import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 await f.save('visit_repair_outcome',{visit:f.earlier.id,completedOn:'2025-01-01',outcome:'Completed',source:'Field completion 13'});
 await f.save('service_classification',{visit:f.later.id,disposition:'Callback',decidedOn:'2025-01-06',source:'Supervisor verified callback'});
 const t=await f.open({subject:'Different leak',reportedOn:'2025-08-01',reportedBy:'Owner',description:'Flashings',priority:'urgent',followUpOn:'2025-08-03'});
 const link=await f.save('service_link',{ticket:t.id,relationship:'Repair',reason:'Separate initial visit'});
 await f.save('visit_repair_outcome',{visit:link.id,completedOn:'2025-08-11',outcome:'Completed',source:'Service slip 25'});
 return {...f,link};
}catch(e){await f.close();throw e;}}