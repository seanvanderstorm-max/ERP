import type {Pool} from 'pg';
import {completedEstimateSource,costLine} from './estimate-data.js';
import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {takeoffInput} from './takeoff-fixture.js';
import {takeoffCommand} from '../../src/takeoffs/service.js';
import {estimateCommand} from '../../src/estimates/service.js';
export async function bindingFixture(db:{pool:Pool;owner:Pool}){
 const f=await completedEstimateSource(db),reviewer={...f.ctx,subject:'Independent binding reviewer'};
 const job=(await createRecord(db.pool,f.ctx,{kind:'jobs',key:'binding-job',payload:{branchId:f.inspection.branchId,customerId:f.customer.id,propertyId:f.property.id,number:'BIND-JOB',name:'Explicit takeoff association',state:'draft'}})).result.record;
 const upload={jobId:job.id,key:'binding-source',filename:'binding-plan.pdf',mediaType:'application/pdf',bytes:Buffer.from('%PDF-1.7\nSynthetic reviewed binding fixture\n%%EOF\n')},options={scanner:{name:'synthetic-binding-test',scan:async()=> 'clean' as const}};
 const file=(await uploadDocument(db.pool,f.ctx,upload,options)).result;
 const takeoffCase={title:'Reviewed binding takeoff',jobId:job.id,documentId:file.document.id,sourceVersionId:file.version.id,input:takeoffInput(),reason:'Explicit association fixture'};
 const takeoff=(await takeoffCommand(db.pool,f.ctx,'create',takeoffCase,'binding-takeoff')).result.record;const calculated=(await takeoffCommand(db.pool,f.ctx,'process',{reason:'Compute'},'binding-process',takeoff.id,1)).result.record;
 const reviewed=(await takeoffCommand(db.pool,reviewer,'review',{resultSha256:calculated.resultSha256,notes:'Review source, scale and quantities'},'binding-review',takeoff.id,2)).result.record;
 const commercial={...f.commercial,assemblies:f.commercial.assemblies.map((a:any)=>({...a,lines:[...a.lines,costLine('unrelated',{label:'Unrelated ventilation',quantity:'2',unit:'each',wastePercent:'0'})]}))};
 const estimate=(await estimateCommand(db.pool,f.ctx,'create',{title:'Takeoff-bound estimate',inspectionId:f.inspection.id,sourceRevision:f.inspection.revision,commercial},'binding-estimate')).result.record;
 const input={lineKey:'roof',takeoffId:takeoff.id,takeoffRevision:reviewed.revision,jobId:job.id,jobRevision:job.revision,quantityKey:'roof-1',selection:'base',targetUnit:'squares',wastePercent:'10',reason:'Explicitly select reviewed roof quantity'};
 return {...f,reviewer,job,upload,file,options,takeoff:reviewed,takeoffCase,estimate,input,commercial};
}
