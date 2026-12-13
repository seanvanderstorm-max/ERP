import {closeActuals} from '../operating-budgets/actual-source.js';
import {conflict,type Env} from './model.js';
export {closeActuals};
export function editable(env:Env){
  if(env.book.state!=='draft')return conflict('The reporting basis is in review or approved. Open another edition to change the approved figures.');
}
export function closeFor(env:Env){
  if(!env.book.close)return conflict('Attach the sealed company income statement for the reporting month first.');
  return env.book.close;
}
