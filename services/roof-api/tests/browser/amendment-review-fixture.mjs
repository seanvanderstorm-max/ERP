import assert from 'node:assert/strict';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export async function inspectAmendment(page,area,state){
  const path=state.path+'/'+state.draft.amendmentId;
  const [response]=await Promise.all([
    page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===path),
    button(area,'Open amendment '+state.title).click()
  ]);
  assert.equal(response.status(),200,await response.text());
  const {latest}=await response.json();
  const detail=area.getByRole('region',{name:'Customer amendment detail',exact:true});
  await detail.getByRole('heading',{name:state.title,exact:true}).waitFor();
  return {detail,latest};
}
export async function reviewPrice(page,state,area,priced,action,note){
  await inspectAmendment(page,area,state);
  await button(area,'Review amendment for presentation').click();
  await area.getByLabel('Amendment review note').fill(note);
  const path=state.path+'/'+state.draft.amendmentId+'/review';
  const {event}=await savedCommand(page,path,()=>button(area,action==='approve'?'Approve for presentation':'Return amendment for correction').click());
  assert.equal(event.review.reviewedRevision,priced.revision);assert.equal(event.review.reviewedSha256,priced.sha256);
  assert.notEqual(event.review.reviewedBy,priced.actor);assert.equal(event.review.note,note);
  assert.deepEqual(event.pricing,priced.pricing);
  const review=area.getByRole('region',{name:'Presentation review',exact:true});
  await review.getByText(note,{exact:false}).first().waitFor();
  return event;
}
