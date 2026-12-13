import {randomUUID} from 'node:crypto';
import type {Pool} from 'pg';
import {operatingGrants,provisionMembership} from '../../scripts/provision-identity.js';
import {claimCommand} from '../../src/claims/service.js';
import {calendarDay} from '../../src/supplements/package-submissions.js';
import {cashFixture} from './cash-fixture.js';

/** Exercise the same accepted billing, receipt and application records the native selector reads. */
export async function createNativeCollectionApplication(db:{pool:Pool;owner:Pool}){
  const cash=await cashFixture(db,[],calendarDay(new Date().toISOString(),'America/Chicago'));
  const policy=await cash.preparePolicy();
  const payerName='Synthetic carrier';
  const receiptReference='NATIVE-CARRIER-RECEIPT-18',applicationReference='NATIVE-CARRIER-APP-19';
  const receiptData={...cash.receiptData(policy,receiptReference,'17500'),
    payer:{role:'carrier',name:payerName,fundsStage:'reported_received'}};
  const receipt=(await cash.createCash('receipt',receiptData,'native-collections-receipt')).result.record;
  const receiptVersionId=(await cash.acceptCash(receipt.id)).result.versionId;
  const appData=cash.applicationData(policy,{id:receipt.id,versionId:receiptVersionId},applicationReference,'9000');
  const application=(await cash.createCash('application',appData,'native-collections-application')).result.record;
  const applicationVersionId=(await cash.acceptCash(application.id)).result.versionId;
  const grants=[...new Set([...operatingGrants,'claim-collections:read','claim-collections:write','claim-collections:export'])];
  const branchIds=[cash.job.branchId];
  async function actor(subject:string){
    const member=await provisionMembership(db.owner,{issuer:'https://synthetic-collections.example.test',subject,
      tenantId:cash.writer.tenantId,entityId:cash.writer.entityId,branchIds,grants,
      operator:'collections-fixture',reason:'Exercise protected same-job native accounting records.'});
    return {...cash.writer,subject:member.id,branchIds,grants};
  }
  const writer=await actor('collections-writer'),reviewer=await actor('collections-reviewer');
  const date=new Date(Date.now()-86400000).toISOString().slice(0,10);
  const data={carrier:payerName,claimReference:'NATIVE-CARRIER-CLAIM-20',lossDate:date,adjusterName:'',adjusterContact:'',status:'reported',notes:''};
  const claim=(await claimCommand(db.pool,writer,'create',{jobId:cash.job.id,jobRevision:cash.job.revision,data},randomUUID())).result.record;
  return {writer,reviewer,claim,job:cash.job,cash,receipt,application,receiptReference,receiptTrace:receiptData.externalReference,applicationReference,
    invoiceReference:cash.invoice.data.reference,invoice:cash.invoice,appliedCents:'9000',receiptCents:'17500',
    source:{kind:'roofus' as const,applicationId:application.id,applicationVersionId,receiptId:receipt.id,receiptVersionId,invoiceId:cash.invoice.id,invoiceVersionId:cash.invoiceVersionId}};
}
