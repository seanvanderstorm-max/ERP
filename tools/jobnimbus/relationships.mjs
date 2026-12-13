// Pure, aggregate-only evaluation of explicitly declared source relationships.
// A saved export is not an independent provider snapshot or permission to import.
import {CATALOG} from './extractor.mjs';
import {createHash} from 'node:crypto';

const families=new Map(CATALOG.filter(c=>c.id).map(c=>[c.family,c]));
const validField=s=>typeof s==='string'&&/^[A-Za-z_][A-Za-z0-9_]{0,79}$/.test(s)&&!['__proto__','prototype','constructor'].includes(s);
const invalid=()=>Object.assign(new Error('Invalid relationship rules.'),{code:'RELATIONSHIP_RULES_INVALID'});

export function validateRelationshipRules(rules){
 if(!Array.isArray(rules)||rules.length<1||rules.length>50)throw invalid();
 return rules.map(rule=>{
  if(!rule||typeof rule!=='object'||Array.isArray(rule)||Object.keys(rule).sort().join(',')!=='fromFamily,fromField,required,toFamily'||!families.has(rule.fromFamily)||!families.has(rule.toFamily)||!validField(rule.fromField)||typeof rule.required!=='boolean')throw invalid();
  return {fromFamily:rule.fromFamily,fromField:rule.fromField,toFamily:rule.toFamily,required:rule.required};
 });
}

const originalId=(row,field)=>{
 const id=row?.raw?.[field];
 return typeof id==='string'&&id.trim()!==''&&id===row.sourceId?id:null;
};

// Records are supplied only by the analyzer after its integrity recheck.
export function evaluateRelationships(summary,records,rules,input){
 const familiesStatus=new Map(summary.families.map(f=>[f.family,f]));
 const checks=rules.map((rule,index)=>{
  const from=familiesStatus.get(rule.fromFamily),to=familiesStatus.get(rule.toFamily);
  const base={index:index+1,fromFamily:rule.fromFamily,toFamily:rule.toFamily,sourceStatus:from?.status??'unknown',targetStatus:to?.status??'unknown'};
  const source=records.get(rule.fromFamily),target=records.get(rule.toFamily);
  if(!source||!target||!['verified','zero_records'].includes(from?.status)||!['verified','zero_records'].includes(to?.status))return {...base,status:'unverified',reason:to?.duplicateIds?'ambiguous_duplicate_parent_ids':'source_or_target_not_verified',examined:null,matched:null,optionalMissing:null,requiredMissing:null,invalidReferences:null,notFound:null};
  const sourceId=families.get(rule.fromFamily).id,targetId=families.get(rule.toFamily).id;
  if(source.some(r=>originalId(r,sourceId)===null)||target.some(r=>originalId(r,targetId)===null))return {...base,status:'unverified',reason:'unsupported_source_ids',examined:null,matched:null,optionalMissing:null,requiredMissing:null,invalidReferences:null,notFound:null};
  const parents=new Set(target.map(r=>originalId(r,targetId)));
  let matched=0,optionalMissing=0,requiredMissing=0,invalidReferences=0,notFound=0;
  for(const row of source){
   const raw=row.raw,value=raw&&typeof raw==='object'&&!Array.isArray(raw)&&Object.hasOwn(raw,rule.fromField)?raw[rule.fromField]:undefined;
   if(value===undefined||value===null||value===''){if(rule.required)requiredMissing++;else optionalMissing++;}
   else if(typeof value!=='string'||!value.trim())invalidReferences++;
   else if(parents.has(value))matched++;
   else notFound++;
  }
  return {...base,status:requiredMissing||invalidReferences||notFound?'review_required':'observed_consistent',reason:null,examined:source.length,matched,optionalMissing,requiredMissing,invalidReferences,notFound};
 });
 const canonical=rules.map(r=>[r.fromFamily,r.fromField,r.toFamily,r.required]);
 const rulesSha256=createHash('sha256').update(JSON.stringify(canonical),'utf8').digest('hex');
 return {engine:'jobnimbus-relationship-analysis-v1',scope:'saved_extraction_only',providerSnapshotVerified:false,importAuthorized:false,rulesHashAlgorithm:'sha256-json-array-v1',rulesSha256,inspectedInputHashAlgorithm:input.algorithm,inspectedInputSha256:input.sha256,checks};
}
