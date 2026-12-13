import {calculateCommercialProgress} from './commercial-progress.mjs';

// Client-side declaration continuity only. These hashes detect accidental
// changes but are not signatures, proof of approval, or server-held history.
const FORMAT='roofus-commercial-progress-declaration-v1';
const invalid=()=>{throw Error('The commercial declaration could not be verified.');};
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
const canonical=value=>{
 if(value===null||typeof value==='string'||typeof value==='boolean'||Number.isSafeInteger(value))return JSON.stringify(value);
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
 return invalid();
};
async function digest(value){
 const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(value)));
 return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
const material=(sequence,previousDigest,input)=>({format:FORMAT,sequence,previousDigest,input,
 authority:'operator_declared_unverified',integrity:'unkeyed_digest_not_authenticated',
 reviewStatus:'not_evaluated',completeness:'not_verified',financialEffect:'none',postingAuthorized:false});
function inspect(value){
 if(!exact(value,['format','sequence','previousDigest','input','authority','integrity','reviewStatus','completeness','financialEffect','postingAuthorized','sha256'])||value.format!==FORMAT||
    value.authority!=='operator_declared_unverified'||value.integrity!=='unkeyed_digest_not_authenticated'||value.reviewStatus!=='not_evaluated'||value.completeness!=='not_verified'||value.financialEffect!=='none'||value.postingAuthorized!==false||
    !Number.isSafeInteger(value.sequence)||value.sequence<1||value.sequence>100||
    !(value.sequence===1?value.previousDigest===null:typeof value.previousDigest==='string'&&/^[a-f0-9]{64}$/.test(value.previousDigest))||
    typeof value.sha256!=='string'||!/^[a-f0-9]{64}$/.test(value.sha256))return invalid();
 // Validate bounded line count and field lengths before cloning external data.
 calculateCommercialProgress(value.input);
}

/** Build an unverified declaration snapshot from validated explicit inputs. */
export async function createCommercialDeclaration(input){
 calculateCommercialProgress(input);
 const data=material(1,null,structuredClone(input));
 return {...data,sha256:await digest(data)};
}

/** Verify consistency, not authenticity, authorization, source or approval. */
export async function verifyCommercialDeclaration(value){
 inspect(value);
 const snapshot=structuredClone(value);
 const input=snapshot.input,preview=calculateCommercialProgress(input);
 if(await digest(material(snapshot.sequence,snapshot.previousDigest,input))!==snapshot.sha256)return invalid();
 return {input,preview,sequence:snapshot.sequence,sha256:snapshot.sha256,authority:'operator_declared_unverified',integrity:'unkeyed_digest_not_authenticated',reviewStatus:'not_evaluated',completeness:'not_verified',financialEffect:'none',postingAuthorized:false};
}

/**
 * Verify every supplied snapshot and its arithmetic continuity. This cannot
 * establish that the chain is complete, authentic, approved or authoritative.
 */
export async function verifyCommercialDeclarationChain(values){
 if(!Array.isArray(values)||!values.length||values.length>100)return invalid();
 for(const value of values)inspect(value);
 const snapshots=structuredClone(values);
 let previous=null;
 for(let i=0;i<snapshots.length;i++){
  const current=await verifyCommercialDeclaration(snapshots[i]);
  if(current.sequence!==i+1||(i===0?snapshots[i].previousDigest!==null:snapshots[i].previousDigest!==previous.sha256))return invalid();
  if(previous){
   const a=previous.input,b=current.input,old=previous.preview.lines;
   if(previous.preview.blockers.length||a.contractReference!==b.contractReference||a.scheduleReference!==b.scheduleReference||b.throughDate<=a.throughDate||old.length!==b.lines.length)return invalid();
   for(let j=0;j<old.length;j++){
    const prior=old[j],line=b.lines[j];
    if(prior.key!==line.key||prior.description!==line.description||prior.scheduledCents!==line.scheduledCents||
       prior.completedWorkCents!==line.previousWorkCents||prior.storedCents!==line.previousStoredCents||
       (BigInt(prior.previousRetainageCents)+BigInt(prior.currentRetainageCents)).toString()!==line.previousRetainageCents)return invalid();
   }
  }
  previous=current;
 }
 return {snapshots:snapshots.length,latest:previous,authority:'operator_declared_unverified',integrity:'unkeyed_digest_not_authenticated',completeness:'not_verified',financialEffect:'none',postingAuthorized:false};
}

/**
 * Carry an operator-declared snapshot forward, deriving prior work, stored
 * balances and retainage rather than asking for those numbers a second time.
 * This does not verify that a prior application was accepted or certified.
 */
export async function continueCommercialDeclaration(previous,change){
 if(!exact(change,['throughDate','lines'])||typeof change.throughDate!=='string'||change.throughDate.length!==10||!Array.isArray(change.lines)||!change.lines.length||change.lines.length>100)return invalid();
 for(const row of change.lines){
  if(!exact(row,['key','currentWorkCents','newStoredCents','storedInstalledCents','currentRetainageCents','storedMaterials'])||typeof row.key!=='string'||row.key.length>64||
     !['currentWorkCents','newStoredCents','storedInstalledCents','currentRetainageCents'].every(k=>typeof row[k]==='string'&&row[k].length<=18)||
     !exact(row.storedMaterials,['eligibility','evidenceReference'])||typeof row.storedMaterials.eligibility!=='string'||row.storedMaterials.eligibility.length>32||
     !(row.storedMaterials.evidenceReference===null||typeof row.storedMaterials.evidenceReference==='string'&&row.storedMaterials.evidenceReference.length<=500))return invalid();
 }
 change=structuredClone(change);
 const prior=await verifyCommercialDeclaration(previous);
 if(prior.sequence>=100||prior.preview.blockers.length||!exact(change,['throughDate','lines'])||typeof change.throughDate!=='string'||change.throughDate<=prior.input.throughDate||!Array.isArray(change.lines)||change.lines.length!==prior.preview.lines.length)return invalid();
 const byKey=new Map();
 for(const row of change.lines){
  if(!exact(row,['key','currentWorkCents','newStoredCents','storedInstalledCents','currentRetainageCents','storedMaterials'])||typeof row.key!=='string'||byKey.has(row.key))return invalid();
  byKey.set(row.key,row);
 }
 const lines=prior.preview.lines.map(old=>{
  const row=byKey.get(old.key);if(!row)return invalid();
  return {key:old.key,description:old.description,scheduledCents:old.scheduledCents,
   previousWorkCents:old.completedWorkCents,currentWorkCents:row.currentWorkCents,
   previousStoredCents:old.storedCents,newStoredCents:row.newStoredCents,storedInstalledCents:row.storedInstalledCents,
   previousRetainageCents:(BigInt(old.previousRetainageCents)+BigInt(old.currentRetainageCents)).toString(),
   currentRetainageCents:row.currentRetainageCents,storedMaterials:structuredClone(row.storedMaterials)};
 });
 const input={contractReference:prior.input.contractReference,scheduleReference:prior.input.scheduleReference,throughDate:change.throughDate,lines};
 calculateCommercialProgress(input);
 const data=material(prior.sequence+1,prior.sha256,input);
 return {...data,sha256:await digest(data)};
}
