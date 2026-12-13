import {actions} from './catalog.js';
import {project,type V,type Env} from './model.js';
import {requireGrant} from '../auth/context.js';
export function buildPlan(events:V[]){
  const result=project(events);
  for(const apply of new Set(actions.map(r=>r.project)))if(apply)apply(result,events);
  return result;
}
export async function retained(env:Env){
  const byAction=new Map(actions.map(r=>[r.action,r]));
  for(const e of env.history){const rule=byAction.get(e.action);if(!rule)throw Error('Unknown retained forecast action');
    for(const g of rule.readGrants??[])requireGrant(env.ctx,g);
    if(rule.retained)await rule.retained(env,e);}
}
