// Browser-side, deterministic property batching. The server independently
// normalizes and checks each received chunk against its declared digest.
const MAX_ROWS=10000,MAX_CHUNKS=256,CHUNK_BYTES=160*1024,REQUEST_BYTES=200*1024;
const encoder=new TextEncoder();
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const invalid=()=>{throw new Error('The property import batches could not be prepared.');};

export function propertyChunkTuple(fileSha256,index,rows){
 if(typeof fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(fileSha256)||!Number.isSafeInteger(index)||index<0||index>=MAX_CHUNKS||!Array.isArray(rows)||!rows.length||rows.length>100)return invalid();
 return ['roofus-property-chunk-v1',fileSha256,index,rows.map(item=>{
  const r=item?.record,id=item?.sourceId;
  if(!r||typeof r!=='object'||Array.isArray(r)||Object.keys(r).sort().join(',')!=='addressLine1,city,customerId,postalCode,stateCode'||typeof id!=='string'||!id.trim()||id.length>512||id.includes('\0')||!id.isWellFormed()||typeof r.customerId!=='string'||!uuid.test(r.customerId)||['addressLine1','city','stateCode','postalCode'].some(k=>typeof r[k]!=='string'||!r[k]||r[k]!==r[k].trim()))return invalid();
  return [id,r.customerId,r.addressLine1,r.city,r.stateCode,r.postalCode];
 })];
}

export async function buildPropertyBatchPlan(fileSha256,rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>MAX_ROWS)return invalid();
 const seen=new Set(),chunks=[];let chunk=[],bytes=2;
 for(const row of rows){
  // Validate even before chunking and reject duplicates across the full file.
  propertyChunkTuple(fileSha256,0,[row]);if(seen.has(row.sourceId))throw new Error('Original property IDs must be unique in this file.');seen.add(row.sourceId);
  const n=encoder.encode(JSON.stringify(row)).length;
  if(chunk.length===100||bytes+n+(chunk.length?1:0)>CHUNK_BYTES){if(!chunk.length)return invalid();chunks.push(chunk);chunk=[];bytes=2;}
  if(bytes+n>CHUNK_BYTES)return invalid();bytes+=n+(chunk.length?1:0);chunk.push(row);
 }
 if(chunk.length)chunks.push(chunk);if(chunks.length>MAX_CHUNKS)throw new Error('This file needs too many batches. Split it into smaller files.');
 const manifest=[];
 for(let i=0;i<chunks.length;i++){
  const tuple=propertyChunkTuple(fileSha256,i,chunks[i]),digest=await crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(tuple)));
  manifest.push({count:chunks[i].length,digest:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')});
 }
 for(let i=0;i<chunks.length;i++)if(encoder.encode(JSON.stringify({fileSha256,manifest,chunkIndex:i,rows:chunks[i]})).length>REQUEST_BYTES)return invalid();
 return {chunks,manifest};
}
