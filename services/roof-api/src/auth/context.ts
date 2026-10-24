import {ApiError} from '../domain/errors.js';
export type RequestContext=Readonly<{
  subject:string;tenantId:string;entityId:string;branchIds:readonly string[];grants:readonly string[];requestId:string;
}>;
export type Authenticator=(authorization:string|undefined)=>Promise<RequestContext>;
export const uuidPattern=/^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
export function assertContext(context:RequestContext):void {
  if(!context||typeof context.subject!=='string'||!context.subject.trim()||context.subject.length>200||
    !uuidPattern.test(context.tenantId)||!uuidPattern.test(context.entityId)||
    !Array.isArray(context.branchIds)||!context.branchIds.every(x=>typeof x==='string'&&uuidPattern.test(x))||
    !Array.isArray(context.grants)||!context.grants.every(x=>typeof x==='string')||
    typeof context.requestId!=='string'||!context.requestId.trim())throw new ApiError('UNAUTHENTICATED',401,'Authentication required');
}
export function requireGrant(context:RequestContext,action:string,branchId?:string):void {
  assertContext(context);
  if(!context.grants.includes(action)||(branchId!==undefined&&!context.branchIds.some(id=>id.toLowerCase()===branchId.toLowerCase())))throw new ApiError('FORBIDDEN',403,'Permission denied');
}
