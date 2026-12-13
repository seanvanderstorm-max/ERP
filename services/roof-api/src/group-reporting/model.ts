import type {PoolClient} from 'pg';
import type {RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {sha} from '../claims/amendment-base.js';
import {id,exact,wording,bad,date,cents,field,type Field,type V} from '../cash-forecasts/model.js';
export {id,exact,wording,bad,date,cents,field};export type {V,Field};
export const table='roof_ops.group_reporting_event',exchange='roof_ops.group_reporting_exchange';
export const conflict=(message:string):never=>{throw new ApiError('GROUP_REPORTING_CONFLICT',409,message);};
export const missing=():never=>{throw new ApiError('NOT_FOUND',404,'Group reporting record not found.');};
export const corrupt=():never=>{throw new ApiError('GROUP_REPORTING_INTEGRITY',503,'The group reporting evidence failed verification.');};
export const note=(s:unknown)=>wording(s,1500,'a reporting note');
export const edition=(e:V)=>({id:e.workbookId,revision:e.revision,sha256:e.sha256});
export function pin(v:V){exact(v,['id','revision','sha256']);if(!Number.isSafeInteger(v.revision)||v.revision<1||!sha(v.sha256))return bad('Select a saved workbook edition.');return {id:id(v.id),revision:v.revision,sha256:v.sha256};}
export function historical(env:Env,v:V,action:string){const p=pin(v),e=env.history[p.revision-1];if(!e||e.workbookId!==p.id||e.sha256!==p.sha256||e.action!==action)return conflict('Choose the exact required edition in this workbook.');return e;}
export type Scope='new'|'group'|'source'|'either'|'inbox';
export type Message={toEntityId:string;toWorkbookId:string|null;kind:string;payload:V;label:string};
export interface Env{c:PoolClient;ctx:RequestContext;workbookId:string;history:V[];book:V;incoming:V[]}
export interface Rule{phase:string;action:string;title:string;scope:Scope;fields:Field[];review?:boolean;grant?:string;
 retained?:(env:Env,e:V)=>Promise<void>;execute:(env:Env,d:V)=>Promise<{data:V;result:V;messages?:Message[]}>}
export function project(events:V[]){const first=events[0],last=events.at(-1);if(!first||!last)return {};
 const state:V={kind:first.result.kind,title:first.result.title,entityId:first.entityId,periodStart:first.result.periodStart,periodEnd:first.result.periodEnd,currency:'USD',state:'open'};
 for(const e of events)for(const [key,value] of Object.entries(e.result.set??{}))state[key]=value;
 return {...state,...edition(last)};}
export function period(start:unknown,end:unknown){const periodStart=date(start),periodEnd=date(end);
 if(periodEnd<periodStart||Date.parse(periodEnd)-Date.parse(periodStart)>365*86400000)return bad('Select a reporting period of at most one year.');return {periodStart,periodEnd};}
export const noteField=field('reason','Reporting note','textarea');
export const uuidField=(key:string,label:string)=>field(key,label,'uuid');
export const eventField=(key:string,label:string,action:string)=>field(key,label,'edition',[action]);
