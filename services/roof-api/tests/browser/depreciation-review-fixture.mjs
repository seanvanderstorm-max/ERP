import {withClaimReviewer} from './independent-claim-reviewer.mjs';
import {createDepreciationPacket} from './depreciation-packet-fixture.mjs';
import {depreciationPanel} from './depreciation-file-fixture.mjs';
import {savedCommand} from './reviewed-supplement-fixture.mjs';
import {worksheetButton as button} from './scope-worksheet-browser.mjs';

export const reviewPanel=area=>area.getByRole('region',{name:'Depreciation packet readiness',exact:true});
export async function readReviewFile(page,base,{refresh=false}={}){
  const area=depreciationPanel(page);
  const [res]=await Promise.all([page.waitForResponse(r=>r.request().method()==='GET'&&new URL(r.url()).pathname===base),
    button(area,(refresh?'Refresh':'Open')+' depreciation collection file').click()]);
  return {area,review:reviewPanel(area),report:await res.json()};
}
export async function reviewRequest(page,base,review,decision,reason){
  await review.getByLabel('Packet review reason',{exact:true}).fill(reason);
  const {event}=await savedCommand(page,base,()=>button(review,decision==='accept'?'Accept depreciation packet':'Return depreciation packet').click());
  return event;
}
export async function makeAcceptedPacket(page,fixture){
  const file=await createDepreciationPacket(page,fixture);
  let accepted;
  await withClaimReviewer(page,fixture,async reviewer=>{
    const {review}=await readReviewFile(reviewer,file.base);
    accepted=await reviewRequest(reviewer,file.base,review,'accept','Independent reviewer checked every requested amount and source.');
  });
  await readReviewFile(page,file.base,{refresh:true});return {...file,accepted};
}
