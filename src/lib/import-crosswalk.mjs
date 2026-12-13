// Local review only. These functions never authorize or create records.
const LIMIT=5*1024*1024, MAX=10000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad=()=>{throw new Error('The customer crosswalk could not be verified.');};

// JSON.parse accepts duplicate keys, including escaped aliases. Reject them at
// every object depth after syntax validation, without exposing private values.
function uniqueJson(text){
 const result=JSON.parse(text);let i=0;
 const ws=()=>{while(i<text.length&&/[\x20\x09\x0a\x0d]/.test(text[i]))i++;};
 const str=()=>{const start=i++;while(i<text.length){if(text[i]==='\\'){i+=2;continue;}if(text[i++]==='"')return JSON.parse(text.slice(start,i));}return bad();};
 function value(depth){if(depth>64)return bad();ws();
  if(text[i]==='{'){i++;const seen=new Set();ws();if(text[i]==='}'){i++;return;}for(;;){ws();const k=str();if(seen.has(k))return bad();seen.add(k);ws();i++;value(depth+1);ws();if(text[i++]==='}')return;}}
  if(text[i]==='['){i++;ws();if(text[i]===']'){i++;return;}for(;;){value(depth+1);ws();if(text[i++]===']')return;}}
  if(text[i]==='"'){str();return;}while(i<text.length&&!/[\x20\x09\x0a\x0d,\]}]/.test(text[i]))i++;
 }
 value(0);return result;
}
const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const exact=(value,keys)=>isObject(value)&&Object.keys(value).sort().join('|')===[...keys].sort().join('|');
const validSource=value=>typeof value==='string'&&!!value.trim()&&value.length<=512&&!value.includes('\0')&&value.isWellFormed();
const validUuid=value=>typeof value==='string'&&uuid.test(value);

/** Read the operator-supplied P7K customer crosswalk. IDs are sensitive. */
export function parseCustomerCrosswalk(bytes,scope){
 try{
  if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT||!isObject(scope)||!validUuid(scope.tenantId)||!validUuid(scope.entityId))return bad();
  const input=uniqueJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!exact(input,['format','kind','fileSha256','tenantId','entityId','mappings'])||input.format!=='roofus-source-crosswalk-v1'||input.kind!=='customers'||typeof input.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.fileSha256)||!validUuid(input.tenantId)||!validUuid(input.entityId)||input.tenantId.toLowerCase()!==scope.tenantId.toLowerCase()||input.entityId.toLowerCase()!==scope.entityId.toLowerCase()||!Array.isArray(input.mappings)||!input.mappings.length||input.mappings.length>MAX)return bad();
  const map=new Map(),targets=new Set();
  for(const item of input.mappings){if(!exact(item,['sourceId','destinationId'])||!validSource(item.sourceId)||!validUuid(item.destinationId))return bad();const id=item.destinationId.toLowerCase();if(map.has(item.sourceId)||targets.has(id))return bad();map.set(item.sourceId,id);targets.add(id);}
  return map;
 }catch{return bad();}
}

/** Resolve exact source customer references to candidates for review only. */
export function resolvePropertyCustomerIds(source,column,crosswalk){
 if(!isObject(source)||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length||source.rows.length>MAX||!Number.isInteger(column)||column<0||column>=source.headers.length||!(crosswalk instanceof Map))throw new Error('Choose the original customer ID column.');
 const errors=[],ids=source.rows.map((row,index)=>{
  const value=Array.isArray(row)?row[column]:null;
  if(!validSource(value)){errors.push({row:index+2,message:'Original customer ID is blank or invalid.'});return null;}
  const id=crosswalk.get(value);if(!validUuid(id)){errors.push({row:index+2,message:'No customer mapping was found.'});return null;}return id.toLowerCase();
 });
 return {ids,errors};
}

/** Check candidate IDs against a fresh, complete scoped customer catalog. */
export function assertCustomerCrosswalkTargets(ids,records){
 if(!Array.isArray(ids)||!ids.length||!Array.isArray(records))throw new Error('Customer targets could not be verified.');
 const byId=new Map();for(const record of records){if(!validUuid(record?.id))throw new Error('Customer targets could not be verified.');const id=record.id.toLowerCase();if(byId.has(id))throw new Error('Customer targets could not be verified.');byId.set(id,record);}
 for(const id of ids){if(!validUuid(id))throw new Error('Customer targets could not be verified.');const record=byId.get(id.toLowerCase());if(!record||record.disabledAt!==null)throw new Error('A mapped customer is missing or unavailable.');}
}
