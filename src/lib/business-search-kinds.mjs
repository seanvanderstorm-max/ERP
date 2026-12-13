const issuedRecord=(label,open,grants)=>({label,open,grants,title:r=>r.name,facts:r=>Object.entries(r.facts)});
export const businessSearchKinds={
 contracts:issuedRecord("Contract references","Open retained contract",["contracts:read","jobs:read","deliveries:read","proposals:read","estimates:read","inspections:read","customers:read","properties:read"]),
 estimates:issuedRecord("Approved estimates","Open approved estimate",["estimates:read","inspections:read","jobs:read"]),
 invoices:issuedRecord("Accepted invoices","Open matching invoice",["billing:read","finance:read","finance:entity","handoff:read","cost:read","completion:read","field:read","production:read","jobs:read","contracts:read","purchasing:read","material-receipts:read","delivery-resolution:read","documents:read","customers:read"]),
 orders:issuedRecord('Issued purchase orders','Open issued purchase order',["purchasing:read","jobs:read","estimates:read","inspections:read","properties:read","customers:read"]),
 properties:{label:'Properties',open:'Open property',grants:['properties:read'],title:r=>r.addressLine1,
 facts:r=>[['City',r.city],['State',r.stateCode],['Postal code',r.postalCode],['Revision',r.revision]]},
};
export function hasSearchAccess(ctx,kind){return (businessSearchKinds[kind]?.grants??[kind+':read']).every(g=>ctx.grants.includes(g));}