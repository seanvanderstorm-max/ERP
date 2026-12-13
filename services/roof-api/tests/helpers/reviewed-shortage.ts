import type {Pool} from 'pg';
import {materialReceiptFixture} from './material-receipt-fixture.js';
import {caseCommand,caseRead} from '../../src/delivery-resolution/service.js';
export async function reviewedShortage(db:{pool:Pool;owner:Pool}){
 const f=await materialReceiptFixture(db);
 const r=(await f.create({...f.data,disposition:'complete'})).result.record;await f.accept(r.id);
 const receipt=await f.get(r.id),proof={date:'2026-10-19',reference:'Site confirmed short shipment',documentId:f.file.document.id,versionId:f.file.version.id};
 const data={title:'Confirmed short shipment',remedy:'no_action',sourceReconciliation:'',requestedRemedy:'Document missing material',supplierResponse:'Confirmed',returnQuantity:'0',authorizedQuantity:'0',dispatchedQuantity:'0',supplierReceivedQuantity:'0',resolvedQuantity:'2',resolution:'Two squares will be sourced separately',replacementReceiptId:null,supplierProof:proof,authorizationProof:null,dispatchProof:null,receiptProof:null,resolutionProof:proof};
 const c=(await caseCommand(db.pool,f.writer,'create',{receiptId:r.id,sourceRevision:receipt.revision,discrepancyKey:'short_delivery:roof:',data},'new-shortage')).result.record;
 await caseCommand(db.pool,f.writer,'submit',{reason:'Review shortage'},'submit-shortage',c.id,1);
 const review=await caseRead(db.pool,f.writer,'get',{id:c.id}) as Record<string,any>;
 await caseCommand(db.pool,f.receiptReviewer,'accept',{reason:'Accepted shortage decision',sha256:review.sha256},'accept-shortage',c.id,review.revision);
 return f;
}
