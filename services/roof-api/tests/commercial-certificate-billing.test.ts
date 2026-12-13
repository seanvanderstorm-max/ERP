import assert from 'node:assert/strict';
import {test} from 'node:test';
import {certificateFixture} from './helpers/certification-fixture.js';

test('a certificate reconciles explicit invoice links and credits without double-counting or posting',async()=>{
 const f=await certificateFixture();
 try{
  const cert=await f.acceptCertificate(),b=f.f,basis=await b.prepareBilling();
  const invoice=(await b.createBilling('invoice',b.invoiceData(basis,'CERT-INV','3500','250'))).result.record;
  const accepted=await b.acceptBilling(invoice.id),version=accepted.result.versionId;
  const url=f.path+'/billing',opening=await f.get(url);
  assert.equal(opening.certifiedCents,'4000');assert.equal(opening.netBilledCents,'0');assert.equal(opening.invoices.length,1);
  const cmd={action:'link',certificateSha256:cert.sha256,invoiceId:invoice.id,invoiceVersionId:version,expectedLinkSha256:null,notes:'Matches exact certified roof work'};
  assert.equal((await f.post(url,cmd,'reviewer','link-proof')).statusCode,201);
  assert.equal((await f.post(url,cmd,'reviewer','link-proof')).json().replayed,true);
  const net=await f.get(url);assert.equal(net.netBilledCents,'3500');assert.equal(net.outstandingCents,'500');
  const credit=(await b.createBilling('credit',b.creditData(basis,invoice,version,'500','25'))).result.record;await b.acceptBilling(credit.id);
  const credited=await f.get(url);assert.equal(credited.netBilledCents,'3000');assert.equal(credited.outstandingCents,'1000');
  const next=await f.application(b.day),nextPath=f.list+'/'+next.revision;
  const d=await f.body('prepare',{...f.draft,certificateDate:b.day},nextPath);await f.save(nextPath,d);
  await f.save(nextPath,await f.body('submit',{},nextPath));const second=await f.save(nextPath,await f.body('accept',{},nextPath),'reviewer');
  const other=await f.get(nextPath+'/billing');assert.equal(other.invoices[0].otherApplication,true);
  assert.equal((await f.post(nextPath+'/billing',{...cmd,expectedLinkSha256:other.invoices[0].linkSha256,certificateSha256:second.sha256})).statusCode,409);
  await f.save(url,{...cmd,action:'unlink',expectedLinkSha256:credited.invoices[0].linkSha256});
  assert.equal((await f.get(url)).outstandingCents,'4000');
  assert.equal((await f.get(f.path)).effective.sha256,cert.sha256);
 }finally{await f.close();}
});
