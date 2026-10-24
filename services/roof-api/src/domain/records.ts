import {ApiError} from './errors.js';
import {uuidPattern} from '../auth/context.js';
export type RecordKind='customers'|'properties'|'jobs';
export type RecordRow={id:string;tenantId:string;entityId:string;revision:number;createdAt:string;updatedAt:string}&Record<string,unknown>;
export type CreateRequest={kind:RecordKind;key:string;payload:Record<string,unknown>};
export type UpdateRequest={kind:RecordKind;id:string;expectedRevision:number;payload:Record<string,unknown>};
export const recordDefinitions={
  customers:{table:'customer',fields:{displayName:'display_name'}},
  properties:{table:'property',fields:{customerId:'customer_id',addressLine1:'address_line1',city:'city',stateCode:'state_code',postalCode:'postal_code'}},
  jobs:{table:'job',fields:{branchId:'branch_id',customerId:'customer_id',propertyId:'property_id',number:'number',name:'name',state:'state'}},
} as const;
export function recordKind(value:unknown):RecordKind{
  if(typeof value!=='string'||!Object.hasOwn(recordDefinitions,value))throw new ApiError('INVALID_REQUEST',400,'Unknown record kind');
  return value as RecordKind;
}
function validate(kindInput:unknown,input:unknown,update:boolean):Record<string,unknown>{
  const kind=recordKind(kindInput);
  if(!input||typeof input!=='object'||Array.isArray(input))throw new ApiError('INVALID_REQUEST',400,'Object payload required');
  const fields=Object.keys(recordDefinitions[kind].fields);
  const entries=Object.entries(input);
  if(!entries.length||entries.some(([key])=>!fields.includes(key)))throw new ApiError('INVALID_REQUEST',400,'Unknown or empty fields');
  const required=fields.filter(f=>!(kind==='jobs'&&f==='state'));
  if(!update&&required.some(f=>!Object.hasOwn(input,f)))throw new ApiError('INVALID_REQUEST',400,'Required fields missing');
  const limits:Record<string,number>={displayName:200,name:200,number:64,addressLine1:250,city:120,stateCode:2,postalCode:20};
  const out:Record<string,unknown>={};
  for(const [key,raw] of entries){
    if(typeof raw!=='string')throw new ApiError('INVALID_REQUEST',400,`${key} must be a string`);
    const value=raw.trim();
    if(!value||(limits[key]&&value.length>limits[key]))throw new ApiError('INVALID_REQUEST',400,`${key} is invalid`);
    if(key.endsWith('Id')&&!uuidPattern.test(value))throw new ApiError('INVALID_REQUEST',400,`${key} must be a UUID`);
    if(key==='stateCode'&&!/^[A-Z]{2}$/.test(value))throw new ApiError('INVALID_REQUEST',400,'stateCode must contain two uppercase letters');
    if(key==='state'&&!['draft','ready','archived'].includes(value))throw new ApiError('INVALID_REQUEST',400,'Invalid job state');
    out[key]=key.endsWith('Id')?value.toLowerCase():value;
  }
  if(kind==='jobs'&&!update&&!Object.hasOwn(out,'state'))out.state='draft';
  return out;
}
export const validateCreate=(kind:unknown,input:unknown)=>validate(kind,input,false);
export const validateUpdate=(kind:unknown,input:unknown)=>validate(kind,input,true);
