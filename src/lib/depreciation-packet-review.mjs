import {canonicalReportJson} from './retained-report-hash.mjs';

export const readinessNames={no_packet:'No packet prepared',awaiting_review:'Awaiting independent review',accepted:'Accepted for filing',returned:'Returned for correction'};
export const readinessIssueNames={missing:'Required evidence missing',stale:'Evidence changed',withdrawn:'Requirement withdrawn'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const pin=e=>e&&id(e.id)&&Number.isSafeInteger(e.revision)&&e.revision>1&&typeof e.sha256==='string'&&/^[a-f\d]{64}$/.test(e.sha256);
const identify=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const reason=v=>typeof v==='string'&&v===v.trim()&&v.length>0&&v.length<=1000&&!/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(v);
export function validPacketReviewFacts(d){
  return d&&pin(d.packet)&&Number.isSafeInteger(d.packetVersion)&&d.packetVersion>0&&['accept','return'].includes(d.decision)&&reason(d.reason);
}
function validReview(e){return validPacketReviewFacts(e)&&pin(e.event)&&e.event.revision>e.packet.revision&&typeof e.actor==='string'&&Boolean(e.actor.trim())&&Number.isFinite(Date.parse(e.createdAt));}
export function validReadiness(r,latest,history,checklist){
  if(!r||!Object.hasOwn(readinessNames,r.status)||!Array.isArray(r.issues)||typeof r.canAccept!=='boolean'||typeof r.canReturn!=='boolean')return false;
  if(!latest)return r.status==='no_packet'&&r.packet===null&&r.packetVersion===null&&r.review===null&&!r.canAccept&&!r.canReturn&&!r.issues.length&&!history?.items?.length;
  if(!same(latest.event,r.packet)||r.packetVersion!==latest.version||r.status==='no_packet')return false;
  const seen=new Set();for(const i of r.issues){
    if(!id(i?.itemId)||typeof i.itemName!=='string'||!i.itemName.trim()||!Object.hasOwn(readinessIssueNames,i.kind)||seen.has(i.itemId))return false;seen.add(i.itemId);
  }
  if(checklist){
    const attached=new Map(latest.evidence.map(v=>[v.itemId,v])),expected=[];
    for(const item of checklist.items){
      const proof=attached.get(item.itemId);
      if(item.status==='withdrawn'&&!proof)continue;
      const kind=item.status==='withdrawn'?'withdrawn':!proof?'missing':item.status!=='completed'||proof.completion.sha256!==item.completion.event.sha256?'stale':null;
      if(kind)expected.push({itemId:item.itemId,itemName:item.itemName,kind});
    }
    if(!same(expected,r.issues))return false;
  }
  if(history&&(!Array.isArray(history.items)||!history.items.every(validReview)||new Set(history.items.map(s=>s.packetVersion)).size!==history.items.length))return false;
  const decision=history?.items.find(v=>v.packetVersion===latest.version)??null;if(!same(r.review,decision))return false;
  if(!decision)return r.status==='awaiting_review'&&(!r.canAccept||r.canReturn&&!r.issues.length);
  return validReview(decision)&&decision.actor!==latest.actor&&same(decision.packet,latest.event)&&r.status===(decision.decision==='accept'?'accepted':'returned')&&!r.canReturn&&!r.canAccept;
}
export function verifyPacketReviewHistory(history,events){
  const reviews=events.filter(e=>e.action==='review_packet');if(!history)return !reviews.length;
  if(!Array.isArray(history.items)||reviews.length!==history.items.length)return false;
  let current=null,currentReviewed=false,found=0;
  for(const e of events){
    if(e.action==='prepare_packet'){current=e;currentReviewed=false;continue;}
    if(e.action!=='review_packet')continue;
    if(!current||currentReviewed||!validPacketReviewFacts(e.data)||e.data.packetVersion!==current.data.version||e.actor===current.actor||!same(e.data.packet,identify(current)))return false;
    const stored={...e.data,event:identify(e),actor:e.actor,createdAt:e.createdAt};
    if(!validReview(stored)||!same(stored,history.items[found++]))return false;currentReviewed=true;
  }
  return true;
}
export function packetReviewCommand(report,decision,explanation,subject){
  const r=report.packetReview,p=report.requestPackets.latest;
  if(!p||!report.file||r.status!=='awaiting_review'||p.actor===subject||!same(p.event,r.packet)||!(decision==='accept'?r.canAccept:decision==='return'&&r.canReturn))
    throw Error('Refresh this edition and its independent review eligibility.');
  const source=explanation.replace(/\r\n/g,'\n').trim();if(!reason(source))throw Error('Enter a review reason of up to 1,000 characters.');
  return {action:'review_packet',expectedRevision:report.revision,expectedSha256:report.sha256,packetVersion:p.version,packetSha256:p.event.sha256,decision,reason:source};
}
