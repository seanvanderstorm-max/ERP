import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const notice=await f.seed('P7GP');return {...f,notice};
}catch(e){await f.close();throw e;}}