import {createHash} from 'node:crypto';
import {uuidPattern} from '../auth/context.js';
import type {RecordKind} from '../domain/records.js';
import {ApiError} from '../domain/errors.js';

// The caller must enforce this against the database's serialized jsonb byte
// length before parsing; JavaScript reserialization is not equivalent.
export const MAX_RECEIPT_BYTES=512*1024;
export type ReceiptMapping={sourceId:string;destinationId:string};
const invalid=():never=>{throw new ApiError('SERVICE_UNAVAILABLE',503,'Import history could not be reviewed');};
const receiptKinds:Record<RecordKind,readonly string[]>={
 customers:['bulk-import-v1:customers'],
 properties:['bulk-import-v1:properties','bulk-reviewed-properties-v1','bulk-planned-properties-chunk-v1'],
 jobs:['bulk-import-v1:jobs','bulk-reviewed-jobs-v1','bulk-planned-jobs-chunk-v1']
};

export function validReceiptSourceId(value:unknown):value is string{
 return typeof value==='string'&&!!value.trim()&&value.length<=512&&(value as string&{isWellFormed():boolean}).isWellFormed()&&!value.includes('\0');
}

/** Validate one retained receipt, preserving original IDs exactly. */
export function parseReceiptMappings(kind:RecordKind,receiptKind:string,response:unknown):ReceiptMapping[]{
 if(!receiptKinds[kind]?.includes(receiptKind)||!response||typeof response!=='object'||Array.isArray(response))return invalid();
 const receipt=response as Record<string,unknown>;
 if(!Number.isSafeInteger(receipt.accepted)||Number(receipt.accepted)<1||Number(receipt.accepted)>100)return invalid();
 if(!Object.hasOwn(receipt,'mappings')){if(receiptKind!=='bulk-import-v1:'+kind)return invalid();return [];}
 if(!Array.isArray(receipt.mappings)||receipt.mappings.length!==receipt.accepted)return invalid();
 const sources=new Set<string>(),destinations=new Set<string>(),mappings:ReceiptMapping[]=[];
 for(const item of receipt.mappings){
  if(!item||typeof item!=='object'||Array.isArray(item))return invalid();
  const entry=item as Record<string,unknown>,sourceId=entry.sourceId,destinationId=entry.destinationId;
  if(!validReceiptSourceId(sourceId)||typeof destinationId!=='string'||!uuidPattern.test(destinationId)||sources.has(sourceId)||destinations.has(destinationId.toLowerCase()))return invalid();
  sources.add(sourceId);destinations.add(destinationId.toLowerCase());mappings.push({sourceId,destinationId});
 }
 return mappings;
}

/** A lookup aid only: the digest does not establish identity or provenance. */
export function receiptSourceDigest(sourceId:string):string{
 if(!validReceiptSourceId(sourceId))return invalid();
 return createHash('sha256').update(sourceId,'utf8').digest('hex');
}

/** Require both the exact source ID and its digest, even in case of collision. */
export function matchesReceiptSource(identity:{sourceId:string;digest:string},expectedId:string):boolean{
 if(!identity||typeof identity!=='object'||!validReceiptSourceId(expectedId))return false;
 return identity.sourceId===expectedId&&identity.digest===receiptSourceDigest(expectedId);
}
