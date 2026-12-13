import {randomUUID} from 'node:crypto';
import {collectionDisputeFixture,payerObservation,reviewInvoice,savedCollectionEvent,sourceEvidence} from './collection-dispute.js';

export async function collectionPromiseFixture(){
  const f=await collectionDisputeFixture();
  try{
    const P='/v1/jobs/'+f.job.id+'/collection-promises',getP=(suffix:string,actor='writer')=>f.app.inject({url:P+suffix,headers:{authorization:actor}}),
      postP=(suffix:string,payload:object,key:string=randomUUID(),actor='writer')=>f.app.inject({method:'POST',url:P+suffix,payload,headers:{authorization:actor,'idempotency-key':key}});
    const offer={action:'record',invoiceSourceId:f.record.id,invoiceSha256:f.verified.sha256,payerIndex:0,disputeId:null,
      promisedBy:'J. Morgan, carrier desk',promisedCents:'5000',promiseDate:'2020-02-16',expectedDate:'2020-02-27',sourceKind:'conversation',
      sourceReference:'J. Morgan confirmed expected payment on the phone',evidence:null};
    const dispute=savedCollectionEvent(await f.post('',f.opening)),linked={...offer,disputeId:dispute.id,sourceKind:'written',sourceReference:'Carrier correspondence 7',evidence:sourceEvidence};
    const capacity=(i=0,linkedId?:string)=>getP('/capacity?invoiceSourceId='+f.record.id+'&payerIndex='+i+(linkedId?'&disputeId='+linkedId:''));
    return {...f,P,getP,postP,offer,dispute,linked,capacity};
  }catch(e){await f.close();throw e;}
}

export async function externalOnJob(f:Awaited<ReturnType<typeof collectionPromiseFixture>>,changes:Record<string,any>={}){
  const A='/v1/jobs/'+f.job.id+'/collection-applications/external',s=payerObservation.source,k=randomUUID();
  const post=(path:string,payload:object,actor='writer')=>f.app.inject({method:'POST',url:path,payload,headers:{authorization:actor,'idempotency-key':randomUUID()}});
  const data={action:'record',sourceSystem:s.sourceSystem,accountReference:s.accountReference,invoiceReference:s.invoiceReference,invoiceDate:s.invoiceDate,invoiceCents:s.invoiceCents,
    payerRole:'carrier',payerName:'PAYER A',receiptReference:'REC-'+k,receiptTrace:'ACH-'+k,receiptDate:'2020-02-19',receiptCents:'8500',applicationReference:'APP-'+k,
    applicationDate:'2020-02-20',appliedCents:'7000',evidence:sourceEvidence,...changes};
  const entry=savedCollectionEvent(await post(A,data)),review=savedCollectionEvent(await post(A+'/'+entry.id,reviewInvoice(entry),'reviewer'));
  return {kind:'external',sourceId:entry.id,reviewSha256:review.sha256};
}
