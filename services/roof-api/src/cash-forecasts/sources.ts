import {requireGrant} from '../auth/context.js';
import {authorizeJob} from '../documents/service.js';
import {proposalHash} from '../proposals/presentation.js';

import {bad,conflict,exact,id,type Env,type Field,type V} from './model.js';
export interface Sources{kind:string;grants:string[];ids:(env:Env,jobId:string,after:string|null,limit:number)=>Promise<string[]>;get:(env:Env,jobId:string,key:string)=>Promise<V|null>}
export const sourceField=(key:string,label:string,sourceKind:string):Field=>({key,label,type:'source',sourceKind});
export const cashLine=(key:string,label:string,sourceKinds?:string[]):Field=>({key,label,type:'line',sourceKinds});
export function option(kind:string,values:V,extra:V={}){const {id,versionId,sha256,jobId,label}=values;
  const pin={id,versionId,sha256,jobId,basisSha256:proposalHash({kind,...values,...extra})};
  return {id,label,pin,...values,...extra};}
async function sourceScope(env:Env,s:Sources,jobId:string){for(const g of s.grants)requireGrant(env.ctx,g);await authorizeJob(env.c,env.ctx,id(jobId),'jobs:read');}
export async function chooseSource(env:Env,s:Sources,selected:V){exact(selected,['id','versionId','sha256','jobId','basisSha256']);const jobId=id(selected.jobId);
  await sourceScope(env,s,jobId);const row=await s.get(env,jobId,id(selected.id));
  if(!row||proposalHash(selected)!==proposalHash(row.pin))return conflict('The source edition or its remaining amount changed. Choose it again.');
  return row;}
export async function sourcePage(env:Env,kind:string,jobId:string,after:string|null,limit:number){
  const {actions}=await import('./catalog.js');const s=actions.map(a=>a.sources).find(s=>s?.kind===kind);if(!s)return bad('Choose an available source type.');await sourceScope(env,s,jobId);
  const items:V[]=[];let cursor=after;
  while(items.length<=limit){const keys=await s.ids(env,jobId,cursor,limit+1);
    for(const key of keys){cursor=key;const row=await s.get(env,jobId,key);if(row)items.push(row);if(items.length>limit)break;}
    if(keys.length<=limit)break;}
  return {items:items.slice(0,limit),nextAfterId:items.length>limit?items[limit-1]!.id:null};}
export const retainSource=(key:string)=>async(env:Env,e:V)=>{await authorizeJob(env.c,env.ctx,id(e.data[key].jobId),'jobs:read');};

