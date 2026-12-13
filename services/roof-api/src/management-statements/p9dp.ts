import {proposalHash} from '../proposals/presentation.js';
import {closeActuals,editable} from './source-close.js';
import {conflict,corrupt,note,pin,rule} from './model.js';
export const actions=[rule('P9DP',async(env,d)=>{
  editable(env);if(env.book.close)return conflict('The workbook already has a sealed close. Start a new statement for a corrected close.');
  const seal=pin(d.seal),source=await closeActuals(env,seal,env.book.month);
  return {data:{seal,reason:note(d.reason)},result:{set:{close:source,accounts:source.rows},seal,evidenceSha256:source.evidenceSha256}};
},async(env,e)=>{
  const source=await closeActuals(env,e.data.seal,env.book.month);
  if(proposalHash(source)!==proposalHash(e.result.set.close)||proposalHash(source.rows)!==proposalHash(e.result.set.accounts))return corrupt();
})];
