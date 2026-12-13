import type {Pool} from 'pg';
import {purchaseIssuanceFixture,syntheticSupplier} from './purchase-issuance-fixture.js';
import {purchasingCommand,purchasingRead} from '../../src/purchasing/service.js';
import {issuanceCommand,runIssue} from '../../src/purchasing/issuance.js';

export async function duplicateSupplierReferences(db:{pool:Pool;owner:Pool},firstSent=false){
  const f=await purchaseIssuanceFixture(db),reference='SUP-494';
  const vendor=(await purchasingCommand(db.pool,f.ctx,'vendor','create',{branchId:f.job.branchId,vendor:{...f.vendor.data,name:'Second roofing supplier'}},'second-vendor')).result.record;
  const order=(await purchasingCommand(db.pool,f.ctx,'order','create',{...f.input,vendorId:vendor.id},'second-order')).result.record;
  await purchasingCommand(db.pool,f.ctx,'order','submit',{reason:'Verify second purchase'},'submit-second',order.id,1);
  const submitted=await purchasingRead(db.pool,f.ctx,'order','get',{id:order.id}) as Record<string,any>;
  await purchasingCommand(db.pool,f.reviewer,'order','prepare',{reason:'Reviewed quantities',sha256:submitted.sha256},'prepare-second',order.id,2);
  for(const id of [f.prepared.id,order.id]){
    const options={...f.options,adapter:syntheticSupplier(db.pool,f.ctx,f.key,{reference,status:firstSent&&id===f.prepared.id?'sent':'acknowledged'})};
    const record=await purchasingRead(db.pool,f.ctx,'order','get',{id}) as Record<string,any>;
    const issued=await issuanceCommand(db.pool,f.authorizer,options,'authorize',id,3,{...f.authInput,sha256:record.sha256},'auth-'+id);
    const issue=issued.result.issue;
    await issuanceCommand(db.pool,f.authorizer,options,'enqueue',issue.id,1,{reason:'Record supplier confirmation'},'queue-'+id);
    await runIssue(db.pool,f.worker,options,issue.id);
  }
  return {f,vendor,order,reference};
}
