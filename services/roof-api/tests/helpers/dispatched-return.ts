import type {Pool} from 'pg';
import {resolutionFixture} from './resolution-fixture.js';
import {caseCommand} from '../../src/delivery-resolution/service.js';
export async function dispatchedReturn(db:{pool:Pool;owner:Pool},acknowledged=false){
 const f=await resolutionFixture(db);
 const dispatched={...f.caseData,supplierResponse:'Return approved',authorizedQuantity:'1',dispatchedQuantity:'1',supplierProof:f.proof,authorizationProof:f.proof,dispatchProof:f.proof};
 const returned=(await f.createCase(dispatched)).result.record;
 await f.acceptCase(returned.id);
 const acknowledge=async()=>{
   await caseCommand(db.pool,f.writer,'reopen',{reason:'Supplier signed for return'},'return-reopen',returned.id,3);
   await caseCommand(db.pool,f.writer,'update',{data:{...dispatched,supplierReceivedQuantity:'1',receiptProof:f.proof}},'return-receipt',returned.id,4);
   return f.acceptCase(returned.id,5,'return-reviewed');
 };
 if(acknowledged)await acknowledge();
 return {...f,returned,acknowledge};
}
