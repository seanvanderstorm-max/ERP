import {createRecord} from '../../src/commands/receipt.js';
import {uploadDocument} from '../../src/documents/service.js';
import {productionCommand} from '../../src/production/service.js';
import {productionFixture} from './production-fixture.js';
import {receiptPng,receiptScanner} from './material-receipt-fixture.js';
import {opPin} from './warehouse-job-stock.js';
import type {warehouse} from './warehouse.js';
export async function warehousePlanning(f:Awaited<ReturnType<typeof warehouse>>){
  const p=await productionFixture(f.db),job=(await createRecord(f.db.pool,p.ctx,{...p.jobRequest,key:'second-plan-job',payload:{...p.jobRequest.payload,number:'PLAN-002',name:'Synthetic second scheduled roof'}})).result.record;
  const file=(await uploadDocument(f.db.pool,p.writer,{jobId:job.id,key:'second-plan-file',filename:'scope.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
  const ev={documentId:file.document.id,versionId:file.version.id};
  const second={...p.planData,title:'Scheduled second roof',materials:[],documents:[ev],scopeEvidence:ev,prerequisites:p.planData.prerequisites.map(r=>({...r,evidence:ev})),
    overrides:['authorization','materials'].map(key=>({key,reason:'Verified synthetic work scheduling exception',evidence:ev}))};
  const planA=(await p.createPlan()).result.record,planB=(await productionCommand(f.db.pool,p.writer,'create',{kind:'plan',branchId:job.branchId,jobId:job.id,data:second},'second-plan-create')).result.record;
  await p.approvePlan(planA.id);await p.approvePlan(planB.id,1,'second-plan');
  const plans=await Promise.all([planA,planB].map(async r=>{const v=await p.getProduction(r.id);return {id:v.id,revision:v.revision,sha256:v.sha256};}));
  const stock=await f.seedStock('SCHEDULE',{usable:'12',damaged:'0',thirdParty:'0'}),opening=await f.save('establish_opening_stock',{stockId:stock.stockId,sourceRevision:stock.revision,sourceSha256:stock.sha256,reason:'Scheduled stock.'});
  const day='2026-10-18',through='2026-10-24';
  const need=(plan:typeof plans[number],quantity:string)=>({opening:opPin(opening),plan,workPackage:'roof',quantity,effectiveDate:day,evidence:'Roof material list'});
  return {opening,stock,plans,day,through,need,firstJob:{id:p.job.id,revision:p.job.revision}};
}
