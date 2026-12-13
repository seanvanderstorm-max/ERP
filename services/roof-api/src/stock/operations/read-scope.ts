import type {RequestContext} from '../../auth/context.js';
import type {Definition} from './journal.js';

const scopes=new Map<string,readonly string[]>();
export function registerReadScopes(definitions:Definition[]){
  scopes.clear();
  for(const d of definitions)scopes.set(d.action,[...(d.access??[])].sort());
  scopes.set('observe_blind_recount',[]);
}
export function visible(ctx:RequestContext,action:string){
  const grants=scopes.get(action);
  return grants!==undefined&&grants.every(g=>ctx.grants.includes(g));
}
export function sameReadScope(operation:string,action:string){
  const left=scopes.get(operation),right=scopes.get(action);
  return left!==undefined&&right!==undefined&&left.length===right.length&&left.every((g,i)=>g===right[i]);
}
