import type {Pool} from 'pg';
import {randomBytes,createHash} from 'node:crypto';
import {deliveryFixture} from './delivery-fixture.js';
import {deliveryCommand,dispatchDelivery,recipientAction,deliveryRead} from '../../src/deliveries/service.js';
import {contractCommand} from '../../src/contracts/service.js';
export async function contractFixture(db:{pool:Pool;owner:Pool},existingSource?:Parameters<typeof deliveryFixture>[1]){
 const f=await deliveryFixture(db,existingSource),d=(await f.create()).result.record;
 await deliveryCommand(db.pool,f.reviewer,'authorize',{artifactSha256:d.artifactSha256,verifiedRecipient:true,acknowledgeSynthetic:true,reason:'Synthetic recipient and artifact verified'},'contract-delivery-auth',d.id,1,f.options);
 await dispatchDelivery(db.pool,f.ctx,d.id,2,'contract-delivery-dispatch',f.options);
 const token=randomBytes(32).toString('base64url');await deliveryCommand(db.pool,f.ctx,'link',{tokenHash:createHash('sha256').update(token).digest('hex')},'contract-recipient-link',d.id,3,f.options);
 await recipientAction(db.pool,token,{action:'sign',artifactSha256:d.artifactSha256,name:d.recipient.name,email:d.recipient.email,consent:true},'contract-test-signature',f.options);
 const execution=await deliveryRead(db.pool,f.ctx,'get',{id:d.id},f.options),contractOptions={syntheticConversions:true,verifier:f.options.adapter},contractInput={title:'Synthetic roofing contract',deliveryId:d.id,sourceRevision:5,reason:'Record the executed test evidence'};
 const record=(key='contract-record')=>contractCommand(db.pool,f.ctx,'record',contractInput,key,undefined,undefined,contractOptions);
 return {...f,execution,contractOptions,contractInput,record};
}
export const acceptance=(r:any)=>({artifactSha256:r.sourceSnapshot.delivery.artifactSha256,handoffSha256:r.handoffSha256,acknowledgeSynthetic:true,notes:'Independent review of exact evidence and planned budget; synthetic only'});
export const newJob=(number='TEST-CONTRACT-1')=>({method:'create',jobNumber:number,jobName:'Synthetic converted roofing job',jobId:null,jobRevision:null,reason:'Reviewed synthetic operational handoff',acknowledgeSynthetic:true});
