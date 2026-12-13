import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {id,exact,wording,bad,cents,field,type Field,type V} from '../cash-forecasts/model.js';
import {pin} from '../group-reporting/model.js';
import {code} from '../group-reporting/accounts.js';
import {definitions} from './definitions.js';
export {id,exact,wording,bad,cents,field,pin,code};export type {V,Field};
export const table='roof_ops.operating_budget_event';
export const conflict=(message:string):never=>{throw new ApiError('BUDGET_CONFLICT',409,message);};
export const missing=():never=>{throw new ApiError('NOT_FOUND',404,'Operating budget not found.');};
export const corrupt=():never=>{throw new ApiError('BUDGET_INTEGRITY',503,'The saved budget evidence failed verification.');};
export const note=(v:unknown)=>wording(v,1500,'a budget note');
export const edition=(e:V)=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export function month(v:unknown):string{
  if(typeof v!=='string'||!/^(?:19|20|21)\d{2}-(?:0[1-9]|1[0-2])$/.test(v))return bad('Enter a calendar month as YYYY-MM.');
  return v;
}
export function integer(v:unknown,min=0,max=1000000):number{
  if(typeof v!=='string'&&typeof v!=='number'||!/^(-?[1-9]\d*|0)$/.test(String(v)))return bad('Enter a whole number.');
  const n=Number(v);if(!Number.isSafeInteger(n)||n<min||n>max)return bad('The whole number is outside the allowed range.');return n;
}
export type Env={c:PoolClient;ctx:RequestContext;workbookId:string;history:V[];book:V};
export type Outcome={data:V;result:V};
export type Rule={phase:string;action:string;title:string;scope:string;fields:Field[];review:boolean;grant?:string;
  execute:(env:Env,data:V)=>Promise<Outcome>|Outcome;retained?:(env:Env,event:V)=>Promise<void>};
export function rule(phase:string,execute:Rule['execute'],retained?:Rule['retained']):Rule{
  const spec=definitions.find(x=>x.phase===phase);if(!spec)throw Error('Unknown budget phase '+phase);
  return {...spec,execute,...(retained?{retained}:{})};
}
export function requireEvent(env:Env,value:V,action:string):V{
  const p=pin(value),e=env.history[p.revision-1];
  if(!e||e.action!==action||e.workbookId!==p.id||e.sha256!==p.sha256)return conflict('Select the exact saved '+action.replaceAll('_',' ')+' edition for this budget.');
  return e;
}
export function latest(env:Env,action:string):V{
  const e=env.history.filter(e=>e.action===action).at(-1);if(!e)return conflict('Complete '+action.replaceAll('_',' ')+' first.');return e;
}
export function project(events:V[]):V{
  if(!events.length)return {};
  const book:V={branches:[],departments:[],accounts:[],lines:[],profiles:[],pools:[],scenarios:[]};
  const lines=new Map<string,V>(),pools=new Map<string,V>();
  for(const e of events){
    Object.assign(book,e.result.set??{});
    const {line,pool,withdrawn}=e.result;
    if(line)lines.set(line.code,line);
    if(pool)pools.set(pool.line,pool);
    if(withdrawn){lines.delete(withdrawn.code);pools.delete(withdrawn.code);}
  }
  book.lines=[...lines.values()];book.pools=[...pools.values()];
  return {...book,...edition(events.at(-1)!)};
}
