import {uploadDocument} from '../../dist/src/documents/service.js';
import {receiptPng,receiptScanner} from '../../dist/tests/helpers/material-receipt-fixture.js';
export async function assetEvidence(source,jobId,label){
  const upload=await uploadDocument(source.pool,source.admin,{jobId,key:'asset-qa-'+label,filename:label+'.png',mediaType:'image/png',bytes:receiptPng},{scanner:receiptScanner});
  const {document,version}=upload.result;
  return {documentId:document.id,versionId:version.id,sha256:version.sha256};
}
