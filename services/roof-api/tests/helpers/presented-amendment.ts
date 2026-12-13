import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {calendarDay} from '../../src/supplements/package-submissions.js';
import {customerEditionFixture} from './customer-edition.js';

export async function presentedAmendmentFixture(){
  const f=await customerEditionFixture();
  try{
    const P=f.amendPath+'/presentations',e=f.customerEdition,presentationCmd={expectedRevision:0,expectedSha256:null,editionRevision:e.revision,
      editionSha256:e.sha256,contentSha256:e.contentSha256,recipientName:'Customer representative',intendedSigner:'Synthetic customer',
      presentedDate:calendarDay(e.createdAt,'America/Chicago'),channel:'customer_portal',sourceReference:'Customer portal confirmation 77'};
    const presentationKey=randomUUID(),sent=await f.post(P,presentationCmd,presentationKey);
    assert.equal(sent.statusCode,201,sent.body);return {...f,P,presentationCmd,presentationKey,presentation:sent.json().event};
  }catch(e){await f.close();throw e;}
}
