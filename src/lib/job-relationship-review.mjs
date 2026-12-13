// Browser-local advisory review; neither source files nor mappings are submitted.
const LIMIT=5*1024*1024,MAX=10000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const bad=()=>{throw new Error('The crosswalk could not be verified.');};
const obj=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x,keys)=>obj(x)&&Object.keys(x).sort().join('|')===[...keys].sort().join('|');
const validId=x=>typeof x==='string'&&!!x.trim()&&x.length<=512&&!x.includes('\0')&&x.isWellFormed();
const validUuid=x=>typeof x==='string'&&uuid.test(x);

// Syntax-validated JSON can still contain duplicate (including escaped) keys.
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

/** Read an operator-supplied, editable P7K crosswalk for the selected scope. */
export function parseJobCrosswalk(bytes,scope,kind){
 try{
  if(!['customers','properties'].includes(kind)||!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>LIMIT||!obj(scope)||!validUuid(scope.tenantId)||!validUuid(scope.entityId))return bad();
  const input=uniqueJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(!exact(input,['format','kind','fileSha256','tenantId','entityId','mappings'])||input.format!=='roofus-source-crosswalk-v1'||input.kind!==kind||typeof input.fileSha256!=='string'||!/^[a-f0-9]{64}$/.test(input.fileSha256)||!validUuid(input.tenantId)||!validUuid(input.entityId)||input.tenantId.toLowerCase()!==scope.tenantId.toLowerCase()||input.entityId.toLowerCase()!==scope.entityId.toLowerCase()||!Array.isArray(input.mappings)||!input.mappings.length||input.mappings.length>MAX)return bad();
  const map=new Map(),targets=new Set();
  for(const item of input.mappings){if(!exact(item,['sourceId','destinationId'])||!validId(item.sourceId)||!validUuid(item.destinationId))return bad();const id=item.destinationId.toLowerCase();if(map.has(item.sourceId)||targets.has(id))return bad();map.set(item.sourceId,id);targets.add(id);}
  return map;
 }catch{return bad();}
}

/** Resolve selected source columns exactly; this is not an import plan. */
export function resolveJobLinks(source,customerColumn,propertyColumn,customerMap,propertyMap){
 if(!obj(source)||!Array.isArray(source.headers)||!Array.isArray(source.rows)||!source.rows.length||source.rows.length>MAX||!Number.isInteger(customerColumn)||customerColumn<0||customerColumn>=source.headers.length||!Number.isInteger(propertyColumn)||propertyColumn<0||propertyColumn>=source.headers.length||customerColumn===propertyColumn||!(customerMap instanceof Map)||!(propertyMap instanceof Map))throw new Error('Choose separate original customer and property ID columns.');
 const rows=source.rows.map(row=>{
  const issues=[],customerSource=Array.isArray(row)?row[customerColumn]:null,propertySource=Array.isArray(row)?row[propertyColumn]:null;
  let customerId=null,propertyId=null;
  if(!validId(customerSource))issues.push('Original customer ID is blank or invalid.');
  else {const id=customerMap.get(customerSource);if(validUuid(id))customerId=id.toLowerCase();else issues.push('No customer mapping was found.');}
  if(!validId(propertySource))issues.push('Original property ID is blank or invalid.');
  else {const id=propertyMap.get(propertySource);if(validUuid(id))propertyId=id.toLowerCase();else issues.push('No property mapping was found.');}
  return {customerId,propertyId,issues};
 });
 return {rows};
}

/** Check candidate targets and their relationship in fresh scoped catalogs. */
export function verifyJobLinkTargets(resolution,customers,properties){
 if(!obj(resolution)||!Array.isArray(resolution.rows)||!resolution.rows.length||resolution.rows.length>MAX||!Array.isArray(customers)||!Array.isArray(properties))throw new Error('The job links could not be verified.');
 function catalog(records,property){const map=new Map();for(const record of records){
  if(!validUuid(record?.id)||property&&!validUuid(record.customerId))throw new Error('The scoped records could not be verified.');
  const id=record.id.toLowerCase();if(map.has(id))throw new Error('The scoped records could not be verified.');map.set(id,record);
 }return map;}
 const customerCatalog=catalog(customers,false),propertyCatalog=catalog(properties,true);
 const rows=resolution.rows.map(row=>{
  if(!obj(row)||!Array.isArray(row.issues)||row.issues.some(x=>typeof x!=='string')||!(row.customerId===null||validUuid(row.customerId))||!(row.propertyId===null||validUuid(row.propertyId))||(!row.customerId||!row.propertyId)&&!row.issues.length)throw new Error('The job links could not be verified.');
  const issues=[...row.issues],customer=row.customerId?customerCatalog.get(row.customerId.toLowerCase()):null,property=row.propertyId?propertyCatalog.get(row.propertyId.toLowerCase()):null;
  if(row.customerId&&(!customer||customer.disabledAt!==null))issues.push('Mapped customer is missing or unavailable.');
  if(row.propertyId&&!property)issues.push('Mapped property is missing or unavailable.');
  if(row.customerId&&customer&&customer.disabledAt===null&&property&&property.customerId.toLowerCase()!==row.customerId.toLowerCase())issues.push('Mapped property belongs to a different customer.');
  return {customerId:row.customerId,propertyId:row.propertyId,issues};
 });
 const issues=rows.filter(row=>row.issues.length).length;return {rows,matched:rows.length-issues,issues};
}
