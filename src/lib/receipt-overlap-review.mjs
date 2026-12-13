// Keep the complete JSON body below the API's 256 KiB limit. Using the longest
// supported kind makes the same plan safe for customers, properties and jobs.
export const REVIEW_REQUEST_BYTES=200*1024, REVIEW_BATCH_ROWS=500;
const encoder=new TextEncoder();
const emptyRequestBytes=encoder.encode(JSON.stringify({kind:'properties',sourceIds:[]})).length;

// Compare opaque IDs exactly. Repeated CSV IDs are sent only once but retain
// every original row in the displayed result.
export function prepareReceiptReview(source,column){
 if(!source||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length||source.rows.length>10000||!Number.isInteger(column)||column<0||column>=source.headers.length)throw Error('Choose a CSV and its original ID column.');
 const ids=[],seen=new Set(),rows=source.rows.map((row,index)=>{
  const sourceId=row?.[column];
  if(typeof sourceId!=='string'||!sourceId.trim()||sourceId.length>512||sourceId.includes('\0')||!sourceId.isWellFormed())throw Error(`Original ID on CSV row ${index+2} is blank or invalid.`);
  if(!seen.has(sourceId)){seen.add(sourceId);ids.push(sourceId);}
  return {row:index+2,sourceId};
 });
 const chunks=[];let chunk=[],bytes=emptyRequestBytes;
 for(const id of ids){
  const itemBytes=encoder.encode(JSON.stringify(id)).length;
  if(chunk.length&&(chunk.length>=REVIEW_BATCH_ROWS||bytes+1+itemBytes>REVIEW_REQUEST_BYTES)){
   chunks.push(chunk);chunk=[];bytes=emptyRequestBytes;
  }
  if(bytes+itemBytes>REVIEW_REQUEST_BYTES)throw Error('An original ID is too large to review.');
  bytes+=(chunk.length?1:0)+itemBytes;chunk.push(id);
 }
 if(chunk.length)chunks.push(chunk);
 return {rows,chunks};
}
export function mergeReceiptReview(rows,results){
 if(!Array.isArray(rows)||!rows.length||!Array.isArray(results))throw Error('The receipt review could not be verified.');
 const map=new Map();for(const item of results){
  if(!item||typeof item.sourceId!=='string'||!['possible_match','no_visible_match'].includes(item.status)||map.has(item.sourceId))throw Error('The receipt review could not be verified.');
  map.set(item.sourceId,item.status);
 }
 const expected=new Set(rows.map(row=>row.sourceId));
 if(map.size!==expected.size||[...expected].some(id=>!map.has(id)))throw Error('The receipt review could not be verified.');
 return rows.map(row=>({...row,status:map.get(row.sourceId)}));
}

// Filtering changes presentation only. The complete review remains available
// to report downloads, and row order (including repeated IDs) is preserved.
export function filterReceiptReview(rows,filter){
 if(!Array.isArray(rows)||!['all','possible_match','no_visible_match'].includes(filter))throw Error('The review filter could not be applied.');
 return filter==='all'?rows:rows.filter(row=>row.status===filter);
}

// Repetition is determined across the complete upload, while the returned
// rows retain the caller's status filter and CSV order. IDs are opaque.
export function filterRepeatedReceiptReview(rows,allRows){
 if(!Array.isArray(rows)||!Array.isArray(allRows))throw Error('The repeated-ID view could not be applied.');
 const counts=new Map();for(const row of allRows)counts.set(row.sourceId,(counts.get(row.sourceId)??0)+1);
 return rows.filter(row=>(counts.get(row.sourceId)??0)>1);
}

// Positions refer to the currently displayed status filter, not the source
// file as a whole. Original IDs are opaque; do not trim or normalize them.
export function findReceiptReviewPositions(rows,sourceId){
 if(!Array.isArray(rows)||typeof sourceId!=='string')throw Error('The review search could not be applied.');
 if(!sourceId.length)return [];
 const positions=[];for(let i=0;i<rows.length;i++)if(rows[i]?.sourceId===sourceId)positions.push(i);
 return positions;
}
