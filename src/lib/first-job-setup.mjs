const catalogs=['customers','properties','jobs'];
const key=id=>typeof id==='string'?id.trim().toLowerCase():'';

export function activeRows(rows,ctx){
  if(!Array.isArray(rows))return [];
  return rows.filter(r=>r&&key(r.id)&&!r.disabledAt&&
    (!r.tenantId||key(r.tenantId)===key(ctx?.tenantId))&&
    (!r.entityId||key(r.entityId)===key(ctx?.entityId)));
}

function choose(rows,id,suggestion){
  if(key(id))return rows.find(row=>key(row.id)===key(id))??null;
  return suggestion??(rows.length===1?rows[0]:null);
}

/** Derive the next user action from the authorized, fully loaded workspace catalogs.
 * A null hasActiveJob means the available data cannot establish whether a job exists. */
export function firstJobSetup({ctx,scope,data,selection={}}={}){
  const grants=new Set(ctx?.grants??[]),assigned=new Set((ctx?.branchIds??[]).map(key));
  const customers=grants.has('customers:read')?activeRows(data?.customers,ctx):[];
  const customerById=new Map(customers.map(row=>[key(row.id),row]));
  const allProperties=grants.has('properties:read')?activeRows(data?.properties,ctx).filter(p=>customerById.has(key(p.customerId))):[];
  const propertyById=new Map(allProperties.map(row=>[key(row.id),row]));
  const branches=activeRows(scope?.branches,ctx).filter(row=>assigned.has(key(row.id)));
  const branchById=new Map(branches.map(row=>[key(row.id),row]));
  const allJobs=grants.has('jobs:read')?activeRows(data?.jobs,ctx).filter(job=>{
    const property=propertyById.get(key(job.propertyId));
    return (job.state==='draft'||job.state==='ready')&&branchById.has(key(job.branchId))&&property&&key(property.customerId)===key(job.customerId);
  }):[];

  // A directly selected property or job supplies its own parents. Any explicit
  // conflicting parent selection wins; never switch a user's chosen customer.
  const requestedJob=key(selection.jobId)?allJobs.find(job=>key(job.id)===key(selection.jobId)):null;
  const suggestedProperty=key(selection.propertyId)?propertyById.get(key(selection.propertyId)):propertyById.get(key(requestedJob?.propertyId));
  const customer=choose(customers,selection.customerId,customerById.get(key(suggestedProperty?.customerId)));
  const properties=customer?allProperties.filter(p=>key(p.customerId)===key(customer.id)):[];
  const property=choose(properties,selection.propertyId,suggestedProperty&&key(suggestedProperty.customerId)===key(customer?.id)?suggestedProperty:null);
  const jobsAtProperty=property?allJobs.filter(job=>key(job.propertyId)===key(property.id)):[];
  const jobs=key(selection.branchId)?jobsAtProperty.filter(job=>key(job.branchId)===key(selection.branchId)):jobsAtProperty;
  const job=choose(jobs,selection.jobId);
  const branch=choose(branches,selection.branchId,branchById.get(key(job?.branchId)));

  const missingRead=catalogs.find(type=>!grants.has(type+':read'));
  const missingCatalog=catalogs.find(type=>!Array.isArray(data?.[type]));
  const missingBranches=!Array.isArray(scope?.branches)||!Array.isArray(ctx?.branchIds);
  const hasActiveJob=missingRead||missingCatalog||missingBranches?null:allJobs.length>0;
  const state={customers,properties,branches,jobs,customer,property,branch,job,hasActiveJob};
  const next=(action,resource,reason=null)=>({...state,action,resource,reason});
  const create=(type,action)=>grants.has(type+':create')?next(action,type):next('blocked',type,'create_access');
  if(missingRead)return next('blocked',missingRead,'read_access');
  if(missingCatalog||missingBranches)return next('blocked',missingCatalog??'branches','data_unavailable');
  if(!branches.length)return next('blocked','branches','no_branch');
  if(!customer)return customers.length?next('select_customer','customers'):create('customers','create_customer');
  if(!property)return properties.length?next('select_property','properties'):create('properties','create_property');
  if(job)return next('open_job','jobs');
  if(jobs.length)return next('select_job','jobs');
  if(!branch)return next('select_branch','branches');
  return create('jobs','create_job');
}
