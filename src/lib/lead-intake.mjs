import {activeRows} from './first-job-setup.mjs';

export function leadIntakeOptions(ctx,scope,data,owners){
  const grants=new Set(ctx.grants);
  const customers=grants.has('customers:read')?activeRows(data.customers,ctx):[];
  const customerIds=new Set(customers.map(c=>c.id));
  const properties=grants.has('properties:read')?activeRows(data.properties,ctx).filter(p=>customerIds.has(p.customerId)):[];
  const ownerBranches=new Set(owners.flatMap(owner=>owner.branchIds));
  const branches=activeRows(scope.branches,ctx).filter(b=>ctx.branchIds.includes(b.id)&&ownerBranches.has(b.id));
  const addProperty=grants.has('properties:create')&&grants.has('properties:read');
  const addCustomer=addProperty&&grants.has('customers:create')&&grants.has('customers:read');
  let blocked='';
  if(!grants.has('leads:create'))blocked='Lead creation access is required.';
  else if(!branches.length)blocked='An administrator must assign an active lead owner to one of your branches.';
  else if(!customers.length&&!addCustomer)blocked='An accessible customer is required to capture this lead.';
  else if(!properties.length&&!addProperty)blocked='An accessible property is required to capture this lead.';
  return {customers,properties,branches,addCustomer,addProperty,blocked};
}
