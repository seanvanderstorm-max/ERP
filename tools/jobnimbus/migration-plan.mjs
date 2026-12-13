// Review-only relationship planning over caller-supplied data. No I/O, network,
// authentication, source completeness assertion, database writes or matching.
const MAX=10000;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=()=>{throw new Error('Invalid migration planning input');};
function object(value,keys){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).sort().join('|')!==[...keys].sort().join('|'))fail();
 return value;
}
function sourceId(value){
 if(typeof value!=='string'||!value.trim()||value.length>512||value.includes('\0')||!value.isWellFormed())fail();
 return value; // Preserve case and all leading/trailing whitespace exactly.
}
function targetId(value){if(typeof value!=='string'||!uuid.test(value))fail();return value.toLowerCase();}
function list(value,keys,transform){
 if(!Array.isArray(value)||value.length>MAX)fail();
 return value.map(v=>transform(object(v,keys)));
}
function frequencies(values){const out=new Map();for(const v of values)out.set(v,(out.get(v)??0)+1);return out;}
function byUniqueTarget(rows){const map=new Map();for(const row of rows){if(map.has(row.id))fail();map.set(row.id,row);}return map;}
function walk(rows){
 const bySource=new Map(),targets=frequencies(rows.map(r=>r.destinationId));
 for(const row of rows){const group=bySource.get(row.sourceId)??[];group.push(row.destinationId);bySource.set(row.sourceId,group);}
 return {bySource,targets};
}
function resolve(id,sourceCounts,crosswalk,destination){
 const issues=[];let destinationId=null;
 if(!sourceCounts.has(id))issues.push('source_missing');
 else if(sourceCounts.get(id)!==1)issues.push('source_id_duplicate');
 const mappings=crosswalk.bySource.get(id)??[];
 if(mappings.length===0)issues.push('mapping_missing');
 else if(mappings.length!==1)issues.push('mapping_ambiguous');
 else{
  const target=mappings[0];
  if(crosswalk.targets.get(target)!==1)issues.push('destination_target_duplicate');
  if(!destination.has(target))issues.push('destination_missing');
  if(!issues.length)destinationId=target;
 }
 return {destinationId,issues};
}
const prefix=(issues,name)=>issues.map(code=>`${name}_${code}`);

/**
 * Build a review-only proposal from exact source IDs, explicitly supplied
 * source-to-destination UUID crosswalks, and a caller-provided destination
 * snapshot. It creates no records, invents no IDs, and verifies no snapshot
 * completeness, authority or permissions. Output contains private IDs.
 */
export function planRelationships(input){
 const root=object(input,['sources','destinations','crosswalk']);
 const source=object(root.sources,['customers','properties','jobs']);
 const dest=object(root.destinations,['customers','properties','branches']);
 const cross=object(root.crosswalk,['customers','properties','branches']);
 const customers=list(source.customers,['id'],r=>({id:sourceId(r.id)}));
 const properties=list(source.properties,['id','customerId'],r=>({id:sourceId(r.id),customerId:sourceId(r.customerId)}));
 const jobs=list(source.jobs,['id','customerId','propertyId','branchId'],r=>({id:sourceId(r.id),customerId:sourceId(r.customerId),propertyId:sourceId(r.propertyId),branchId:sourceId(r.branchId)}));
 const dc=byUniqueTarget(list(dest.customers,['id'],r=>({id:targetId(r.id)})));
 const dp=byUniqueTarget(list(dest.properties,['id','customerId'],r=>({id:targetId(r.id),customerId:targetId(r.customerId)})));
 const db=byUniqueTarget(list(dest.branches,['id'],r=>({id:targetId(r.id)})));
 const parseWalk=rows=>walk(list(rows,['sourceId','destinationId'],r=>({sourceId:sourceId(r.sourceId),destinationId:targetId(r.destinationId)})));
 const wc=parseWalk(cross.customers),wp=parseWalk(cross.properties),wb=parseWalk(cross.branches);
 const cc=frequencies(customers.map(r=>r.id)),pc=frequencies(properties.map(r=>r.id)),jc=frequencies(jobs.map(r=>r.id));
 // Branch source identities are the exact branch references present in jobs;
 // repeated job references intentionally do not make a branch ambiguous.
 const bc=new Map(jobs.map(r=>[r.branchId,1]));
 const globalIssues=[];
 if(!customers.length&&!properties.length&&!jobs.length)globalIssues.push({kind:'sources',sourceId:null,code:'no_source_records'});
 for(const [kind,w,known] of [['customers',wc,cc],['properties',wp,pc],['branches',wb,bc]])
  for(const id of w.bySource.keys())if(!known.has(id))globalIssues.push({kind,sourceId:id,code:'mapping_source_missing'});
 const customerPlans=customers.map(r=>({sourceId:r.id,...resolve(r.id,cc,wc,dc)}));
 const propertyPlans=properties.map(r=>{
  const own=resolve(r.id,pc,wp,dp),parent=resolve(r.customerId,cc,wc,dc),issues=[...own.issues,...prefix(parent.issues,'customer')];
  if(own.destinationId&&parent.destinationId&&dp.get(own.destinationId).customerId!==parent.destinationId)issues.push('destination_customer_mismatch');
  return {sourceId:r.id,destinationId:issues.length?null:own.destinationId,customerId:parent.destinationId,issues};
 });
 const customerRows=new Map(customers.map((r,i)=>[r.id,customerPlans[i]]));
 const propertyRows=new Map(properties.map((r,i)=>[r.id,{source:r,plan:propertyPlans[i]}]));
 const jobPlans=jobs.map(r=>{
  const issues=[];if(jc.get(r.id)!==1)issues.push('source_id_duplicate');
  const customer=customerRows.get(r.customerId),property=propertyRows.get(r.propertyId);
  if(!customer)issues.push('source_customer_missing');else issues.push(...prefix(customer.issues,'customer'));
  if(!property)issues.push('source_property_missing');else{
   if(property.source.customerId!==r.customerId)issues.push('source_customer_mismatch');
   issues.push(...prefix(property.plan.issues,'property'));
  }
  const branch=resolve(r.branchId,bc,wb,db);issues.push(...prefix(branch.issues,'branch'));
  return {sourceId:r.id,customerId:customer?.destinationId??null,propertyId:property&&property.source.customerId===r.customerId?property.plan.destinationId:null,branchId:branch.destinationId,issues};
 });
 const hasIssues=globalIssues.length||[...customerPlans,...propertyPlans,...jobPlans].some(r=>r.issues.length);
 return {mode:'review_only',status:hasIssues?'review_required':'ready_for_review',migrationReady:false,sourceCompletenessVerified:false,destinationSnapshotVerified:false,customers:customerPlans,properties:propertyPlans,jobs:jobPlans,globalIssues};
}
