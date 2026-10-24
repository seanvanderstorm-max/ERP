import type {Pool} from 'pg';
import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {operatingGrants} from '../../scripts/provision-identity.js';
import {tenantAWriter,branchAId} from './principals.js';
export const takeoffInput=()=>({locator:'Drawing A1, roof plan; locator declared by preparer',scale:'1',scaleBasis:'Dimensions entered in real-world feet; no pitch inferred',limitations:'Source referenced manually. Confirm roof slope and dimensions before ordering.',lines:[{key:'roof-1',label:'Main roof plane',method:'rectangle',unit:'ft',quantity:null,length:'40',width:'25',wastePercent:'10',confidence:'medium',limitations:'Plan area only; slope adjustment not included'}]});
export async function takeoffFixture(db:{pool:Pool},clean=true){
 const ctx={...tenantAWriter,grants:[...operatingGrants]},reviewer={...ctx,subject:'Independent takeoff reviewer'};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'takeoff-c',payload:{displayName:'Synthetic takeoff customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'takeoff-p',payload:{customerId:customer.id,addressLine1:'30 Synthetic Plan Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const job=(await createRecord(db.pool,ctx,{kind:'jobs',key:'takeoff-j',payload:{branchId:branchAId,customerId:customer.id,propertyId:property.id,number:'TAKEOFF-TEST',name:'Synthetic takeoff roof',state:'draft'}})).result.record;
 const bytes=Buffer.from('%PDF-1.7\nSynthetic test bytes; not a parsed roof drawing.\n%%EOF\n');
 const options=clean?{scanner:{name:'synthetic-test-only',scan:async()=> 'clean' as const}}:{};
 const upload={jobId:job.id,key:'takeoff-source',filename:'synthetic-plan.pdf',mediaType:'application/pdf',bytes};
 const file=(await uploadDocument(db.pool,ctx,upload,options)).result;
 const input={title:'Synthetic roof takeoff',jobId:job.id,documentId:file.document.id,sourceVersionId:file.version.id,input:takeoffInput(),reason:'Manually reference retained private plan'};
 return {ctx,reviewer,customer,property,job,file,input,upload,options};
}
