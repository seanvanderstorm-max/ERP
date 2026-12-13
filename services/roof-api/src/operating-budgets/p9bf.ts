import {bad,code,integer,note,rule,wording,type Rule} from './model.js';
import {editable,unique} from './dimensions.js';
export const actions:Rule[]=[rule('P9BF',(env,d)=>{
  editable(env);if(!Array.isArray(d.weights)||d.weights.length!==12)return bad('Enter one weight per fiscal month.');
  const weights=d.weights.map((v:unknown)=>integer(v,0,10000)) as number[];
  if(weights.reduce((a,b)=>a+b,0)!==10000)return bad('The twelve weights must total 10,000 basis points.');
  const profile={code:code(d.code),label:wording(d.label,160,'a profile name'),weights};unique(env.book.profiles,'code',profile.code);
  return {data:{...profile,reason:note(d.reason)},result:{profile,set:{profiles:[...env.book.profiles,profile]}}};
})];
