import type {Pool} from 'pg';
import {payableFixture} from './payable-fixture.js';
import {caseCommand,caseRead} from '../../src/delivery-resolution/service.js';
export async function returnCreditFixture(db:{pool:Pool;owner:Pool}){
 const f=await payableFixture(db,true),tax=await f.prepareTax(),credit=(await f.createPayable('credit',f.payableData(tax))).result.record;
 await f.acceptPayable(credit.id);
 const proof={date:'2026-10-20',documentId:f.file.document.id,versionId:f.file.version.id,reference:'Supplier signed receipt'};
 const data={title:'Returned materials for credit',remedy:'return',sourceReconciliation:'',requestedRemedy:'Return damaged square',supplierResponse:'Return received',
   returnQuantity:'1',authorizedQuantity:'1',dispatchedQuantity:'1',supplierReceivedQuantity:'1',resolvedQuantity:'1',resolution:'Supplier received one square',replacementReceiptId:null,
   supplierProof:proof,authorizationProof:proof,dispatchProof:proof,receiptProof:proof,resolutionProof:proof};
 const receipt=await f.get(f.physical.id);
 const created=(await caseCommand(db.pool,f.writer,'create',{receiptId:receipt.id,sourceRevision:receipt.revision,discrepancyKey:'damaged:roof:',data},'case-return')).result.record;
 await caseCommand(db.pool,f.writer,'submit',{reason:'Review supplier receipt'},'case-submit',created.id,1);
 const review=await caseRead(db.pool,f.writer,'get',{id:created.id}) as Record<string,any>;
 await caseCommand(db.pool,f.receiptReviewer,'accept',{reason:'Return evidence accepted',sha256:review.sha256},'case-accept',created.id,review.revision);
 return {f,credit,created};
}
