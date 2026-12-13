import type {PoolClient} from 'pg';
import {uuidPattern,type RequestContext} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';
import {exact} from '../estimates/calculation.js';
import {proposalHash} from '../proposals/presentation.js';
import {calculateTakeoff} from '../takeoffs/calculation.js';
import {takeoffAccess} from '../takeoffs/service.js';
import {scopeLineKey} from './scope-location.js';

type Data=Record<string,any>;
export type MeasurementEvidence={versionId:string;takeoffId:string;revision:number;sha256:string};
const invalid=(message:string):never=>{throw new ApiError('INVALID_REQUEST',400,message);};
const integrity=():never=>{throw new ApiError('CLAIM_MEASUREMENT_INTEGRITY',503,'The retained reviewed roof measurement could not be verified.');};
const unavailable=():never=>{throw new ApiError('MEASUREMENT_SOURCE_CONFLICT',409,'Select an independently reviewed measurement from this claim’s job.');};
export function measurementField(line:Data):{measurementEvidence?:MeasurementEvidence}{
  if(!Object.hasOwn(line,'measurementEvidence'))return {};
  const pin=line.measurementEvidence;
  exact(pin,['takeoffId','versionId','revision','sha256']);
  if(typeof pin.takeoffId!=='string'||!uuidPattern.test(pin.takeoffId)||typeof pin.versionId!=='string'||!uuidPattern.test(pin.versionId)||
    !Number.isSafeInteger(pin.revision)||pin.revision<1||pin.revision>2147483647||typeof pin.sha256!=='string'||!/^[0-9a-f]{64}$/.test(pin.sha256))
    return invalid('Select a specific reviewed roof measurement revision.');
  return {measurementEvidence:{takeoffId:pin.takeoffId.toLowerCase(),versionId:pin.versionId.toLowerCase(),revision:pin.revision,sha256:pin.sha256}};
}
const sourceQuery=`SELECT v.*,t.job_id,t.branch_id,t.customer_id,t.property_id FROM roof_ops.takeoff_version v
  JOIN roof_ops.takeoff t ON (t.tenant_id,t.entity_id,t.id)=(v.tenant_id,v.entity_id,v.takeoff_id)
  WHERE t.job_id=$1 AND t.branch_id=$2 AND v.action='review'`;
function reviewed(row:Data){
  const s=row.snapshot;
  if(!s||s.tenantId!==row.tenant_id||s.entityId!==row.entity_id||s.id!==row.takeoff_id||s.revision!==row.number||s.jobId!==row.job_id||
    s.branchId!==row.branch_id||s.customerId!==row.customer_id||s.propertyId!==row.property_id||s.state!=='reviewed'||!s.reviewedBy||
    s.reviewedBy!==row.actor||s.reviewedBy===s.preparedBy||proposalHash(s)!==row.snapshot_sha256||!s.result||proposalHash(s.result)!==s.resultSha256)
    return integrity();
  try{if(proposalHash(calculateTakeoff(s.input))!==s.resultSha256)return integrity();}catch{return integrity();}
  return {takeoffId:s.id as string,versionId:row.id as string,revision:row.number as number,sha256:row.snapshot_sha256 as string,title:s.title as string};
}
export async function measurementOptions(c:PoolClient,ctx:RequestContext,job:Data,query:Data){
  takeoffAccess(ctx);
  exact(query,['limit','afterId'],[]);
  const {limit='50',afterId}=query;
  if(typeof limit!=='string'||!/^(?:[1-9]\d?|100)$/.test(limit)||afterId!==undefined&&(typeof afterId!=='string'||!uuidPattern.test(afterId)))
    return invalid('Use a valid measurement cursor and a page size from 1 to 100.');
  const records=(await c.query(sourceQuery+' AND ($3::uuid IS NULL OR v.id>$3) ORDER BY v.id LIMIT $4',
    [job.id,job.branchId,afterId??null,Number(limit)+1])).rows;
  const page=records.slice(0,Number(limit)).map(reviewed);
  return {records:page,nextCursor:records.length>page.length?page.at(-1)!.versionId:null};
}
export async function measurementDetail(c:PoolClient,ctx:RequestContext,job:Data,versionId:string){
  takeoffAccess(ctx);
  if(!uuidPattern.test(versionId))return invalid('Choose a valid roof measurement revision.');
  const row=(await c.query(sourceQuery+' AND v.id=$3',[job.id,job.branchId,versionId])).rows[0];
  if(!row)throw new ApiError('NOT_FOUND',404,'Reviewed roof measurement not found on this claim’s job.');
  const summary=reviewed(row);
  const quantities=row.snapshot.result.lines.map((line:Data)=>({key:line.key,label:line.label,baseQuantity:line.baseQuantity,
    quantityWithWaste:line.quantityWithWaste,unit:line.canonicalUnit}));
  return {...summary,quantities};
}
export async function verifyMeasurementLinks(c:PoolClient,jobId:string,branchId:string,lines:Data[]|undefined,retained:boolean){
  const pins=(lines??[]).flatMap(line=>line.measurementEvidence?[line.measurementEvidence as MeasurementEvidence]:[]);
  if(!pins.length)return;
  const ids=[...new Set(pins.map(pin=>pin.versionId))];
  const rows=(await c.query(sourceQuery+' AND v.id=ANY($3::uuid[])',[jobId,branchId,ids])).rows;
  const checked=new Map(rows.map(row=>[row.id,reviewed(row)]));
  for(const pin of pins){
    const found=checked.get(pin.versionId);
    if(!found||found.takeoffId!==pin.takeoffId||found.revision!==pin.revision||found.sha256!==pin.sha256)
      return retained?integrity():unavailable();
  }
}
export function requireNewMeasurementAccess(ctx:RequestContext,lines:Data[]|undefined,previous:Data[]|undefined){
  const key=(line:Data)=>scopeLineKey({code:line.code,roofLocation:line.roofLocation});
  const old=new Map((previous??[]).map(line=>[key(line),line.measurementEvidence]));
  if(lines?.some(line=>line.measurementEvidence&&(!old.get(key(line))||proposalHash(old.get(key(line)))!==proposalHash(line.measurementEvidence))))takeoffAccess(ctx);
}
