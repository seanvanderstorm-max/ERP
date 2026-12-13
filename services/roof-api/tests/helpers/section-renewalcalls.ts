import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const notice=await f.seed('P7GP'),contact=await f.save('renewal_contact',{notice,contactedOn:'2025-11-03',outcome:'Reached representative',contact:'Facilities lead',replyOn:'2025-11-12',owner:'Service coordinator',source:'Call log 14'});
 const note=await f.save('renewal_conversation',{contact:contact.id,discussion:'Customer reviewing the maintenance scope',source:'Spoke with facilities on the office line'});
 const call=await f.save('undecided_followup',{conversation:note.id,scheduledOn:'2025-11-03',dueOn:'2025-12-03',reason:'Call after facilities budget meeting'});return {...f,notice,contact,note,call};
}catch(e){await f.close();throw e;}}