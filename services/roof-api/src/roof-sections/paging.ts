import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';

export const invalidReport=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
export function reportId(value:unknown){
  if(typeof value!=='string'||!uuidPattern.test(value))return invalidReport('Invalid record ID.');
  return value.toLowerCase();
}
export function pageLimit(value:unknown){
  if(value===undefined)return 25;
  if(typeof value!=='string'||!/^[1-9]\d{0,2}$/.test(value)||Number(value)>100)return invalidReport('Page size must be from 1 to 100.');
  return Number(value);
}
export function choice(value:unknown,allowed:string[]){
  if(value===undefined)return 'all';
  if(typeof value!=='string'||!allowed.includes(value))return invalidReport('Choose an available report filter.');
  return value;
}
export function reportCursor(scope:string,order:string,id:string){
  return Buffer.from(JSON.stringify([scope,order,id])).toString('base64url');
}
export function readReportCursor(input:unknown,scope:string,pattern:RegExp){
  if(input===undefined)return null;
  if(typeof input!=='string'||input.length>300||!/^[-_A-Za-z0-9]+$/.test(input))return invalidReport('Invalid report cursor.');
  try{
    const parsed=JSON.parse(Buffer.from(input,'base64url').toString('utf8'));
    if(!Array.isArray(parsed)||parsed.length!==3||parsed[0]!==scope||typeof parsed[1]!=='string'||!pattern.test(parsed[1])||
      typeof parsed[2]!=='string'||!uuidPattern.test(parsed[2])||reportCursor(scope,parsed[1],parsed[2])!==input)throw Error();
    return {order:parsed[1],id:parsed[2]};
  }catch{return invalidReport('Reopen the report for the selected filters and access scope.');}
}
