import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const notice=await f.seed('P7GP'),contact=await f.save('renewal_contact',{notice,contactedOn:'2025-11-03',outcome:'Reached representative',contact:'Facilities lead',replyOn:'2025-11-12',owner:'Service coordinator',source:'Call log 14'});
 const note=await f.save('renewal_conversation',{contact:contact.id,discussion:'Customer reviewing the maintenance scope',source:'Spoke with facilities on the office line'});
 return {...f,notice,contact,note};
}catch(e){await f.close();throw e;}}