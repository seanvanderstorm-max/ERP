import type {Pool} from 'pg';
import {purchaseIssuanceFixture} from './purchase-issuance-fixture.js';
import {issuanceCommand,runIssue} from '../../src/purchasing/issuance.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';
import {uploadDocument} from '../../src/documents/service.js';
import {materialReceiptCommand,materialReceiptRead} from '../../src/material-receipts/service.js';
export const receiptPng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1kAAAAASUVORK5CYII=','base64');
export const receiptScanner={name:'isolated-synthetic-packing-slip-scanner',async scan(){return 'clean' as const;}};
export async function materialReceiptFixture(db:{pool:Pool;owner:Pool}){
 const f=await purchaseIssuanceFixture(db),issue=(await f.authorize()).result.issue;await issuanceCommand(db.pool,f.authorizer,f.options,'enqueue',issue.id,1,{reason:'Queue synthetic receipt source'},'receipt-source-enqueue');const ack=(await runIssue(db.pool,f.worker,f.options,issue.id)).issue!;
 const member=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'test-material-receipt-reviewer',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[...f.ctx.branchIds],grants:[...operatingGrants],operator:'receipt-test',reason:'Explicit independent receipt review assignment'}),writer=f.authorizer,reviewer={...f.ctx,subject:member.id,grants:[...operatingGrants]};
 const file=(await uploadDocument(db.pool,writer,{jobId:f.job.id,key:'packing-slip',filename:'packing-slip.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner})).result;
 const data={title:'Roof material delivery',deliveredOn:'2026-10-18',destination:ack.payload.document.destination,packingSlipRef:'SLIP-1',evidence:{documentId:file.document.id,versionId:file.version.id},disposition:'partial',lines:[{key:'roof',unit:'squares',received:'4',damaged:'1',rejected:'2',observations:'Four usable, one damaged held and two rejected on arrival'}],exceptions:[],observations:'Synthetic receiving observation',followup:'Hold damaged unit for supplier follow-up; rejected units were turned away'};
 const create=(value:any=data,key='receipt-create')=>materialReceiptCommand(db.pool,writer,'create',{issueId:ack.id,sourceRevision:ack.revision,data:value},key);
 const get=(id:string)=>materialReceiptRead(db.pool,writer,'get',{id}) as Promise<any>;
 async function accept(id:string,revision=1,key='receipt',acknowledgeDiscrepancies=true){await materialReceiptCommand(db.pool,writer,'submit',{reason:'Observed quantities and private packing slip ready'},key+'-submit',id,revision);const r=await get(id);return materialReceiptCommand(db.pool,reviewer,'accept',{reason:'Independent physical receipt and discrepancies reviewed',sha256:r.sha256,acknowledgeDiscrepancies},key+'-accept',id,r.revision);}
 return {...f,ack,writer,receiptReviewer:reviewer,file,data,create,get,accept};
}
