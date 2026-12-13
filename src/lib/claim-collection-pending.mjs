// Per-tab recovery markers only. No payload, names, amounts, notes or raw
// identity values are stored. Storage is not an authentication boundary and
// can be lost or modified; the server still validates scope and idempotency.
const format='roofus-collection-pending-v1';
const unavailable=()=>{throw Error('Safe retry storage is unavailable or invalid. Do not save; inspect the current observations first.');};
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const digestPattern=/^[0-9a-f]{64}$/;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
async function digest(value){
 try{const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');}catch{return unavailable();}
}
function store(){try{const s=globalThis.sessionStorage;if(!s)unavailable();return s;}catch{return unavailable();}}

/** Scope intentionally excludes grants/revisions so revocation or a new claim
 * revision cannot make an unresolved marker disappear for the same member. */
export async function collectionPendingScope(ctx,claim){
 if(typeof ctx?.subject!=='string'||!ctx.subject||ctx.subject.length>200||!uuid(ctx.tenantId)||!uuid(ctx.entityId)||!uuid(claim?.id)||!uuid(claim?.jobId))return unavailable();
 return 'roofus:collection-pending:'+await digest([format,ctx.subject,ctx.tenantId.toLowerCase(),ctx.entityId.toLowerCase(),claim.id.toLowerCase(),claim.jobId.toLowerCase()]);
}
export async function collectionPendingTarget(scope,recordId){
 if(typeof scope!=='string'||!scope.startsWith('roofus:collection-pending:')||!uuid(recordId))return unavailable();
 return digest([format,scope,recordId.toLowerCase()]);
}
function validate(value){
 if(!exact(value,['format','requestKey','action','target','expectedRevision','claimRevision','createdAt'])||value.format!==format||!uuid(value.requestKey)||!['create','update'].includes(value.action)||!Number.isSafeInteger(value.claimRevision)||value.claimRevision<1||!Number.isSafeInteger(value.createdAt)||value.createdAt<1||
   !(value.action==='create'?value.target===null&&value.expectedRevision===null:typeof value.target==='string'&&digestPattern.test(value.target)&&Number.isSafeInteger(value.expectedRevision)&&value.expectedRevision>0))return unavailable();
 return value;
}
export function readCollectionPending(scope){
 try{const value=store().getItem(scope);if(value===null)return null;if(value.length>1000)return unavailable();return validate(JSON.parse(value));}catch{return unavailable();}
}
export function armCollectionPending(scope,value){
 try{const s=store();validate(value);if(s.getItem(scope)!==null)return unavailable();const encoded=JSON.stringify(value);s.setItem(scope,encoded);if(s.getItem(scope)!==encoded)return unavailable();return value;}catch{return unavailable();}
}
export function clearCollectionPending(scope,expected){
 try{const s=store(),current=readCollectionPending(scope);if(!current||JSON.stringify(current)!==JSON.stringify(validate(expected)))return unavailable();s.removeItem(scope);if(s.getItem(scope)!==null)return unavailable();}catch{return unavailable();}
}
export async function newCollectionPending(scope,{requestKey,record,claimRevision}){
 const value={format,requestKey,action:record?'update':'create',target:record?await collectionPendingTarget(scope,record.id):null,expectedRevision:record?record.revision:null,claimRevision,createdAt:Date.now()};return validate(value);
}
