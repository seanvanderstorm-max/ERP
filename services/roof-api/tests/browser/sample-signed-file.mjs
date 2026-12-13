import {randomUUID} from 'node:crypto';
import {uploadDocument} from '../../dist/src/documents/service.js';

export async function sampleSignedFile(page,fixture,type,text,previous=null){
  const paper=await page.context().newPage();
  let bytes;
  try{
    await paper.setContent('<!doctype html><html lang="en"><title>Synthetic instrument</title><body><main></main></body></html>');
    await paper.locator('main').evaluate((el,content)=>el.textContent=content,text);
    bytes=await paper.pdf({format:'Letter'});
  }finally{await paper.close();}
  const file={jobId:fixture.job?.id??fixture.claim.jobId,key:randomUUID(),filename:'sample-'+type+'.pdf',mediaType:'application/pdf',bytes};
  if(previous)Object.assign(file,{documentId:previous.document.id,expectedRevision:previous.document.revision});
  return (await uploadDocument(fixture.db.pool,fixture.ctx,file,{scanner:{name:'synthetic-browser-only',scan:async()=>'clean'}})).result;
}
