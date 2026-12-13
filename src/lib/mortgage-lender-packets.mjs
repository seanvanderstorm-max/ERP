import {validDueDate} from './claim-worksheet-questions.mjs';
import {collectionText,validCollectionEvidence} from './mortgage-endorsements.mjs';
import {canonicalReportJson} from './retained-report-hash.mjs';
export const lenderChannels={email:'Email',lender_portal:'Lender portal',mail:'Mail',courier:'Courier',in_person:'In person',other:'Other'};
const id=v=>typeof v==='string'&&/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(v);
const sha=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const text=v=>typeof v==='string'&&Boolean(v.trim());
const pin=p=>p&&id(p.id)&&Number.isSafeInteger(p.revision)&&p.revision>0&&sha(p.sha256);
const same=(a,b)=>canonicalReportJson(a)===canonicalReportJson(b);
const pinEvent=e=>({id:e.id,revision:e.revision,sha256:e.sha256});
function validDelivery(d){
  if(!d||!id(d.packetId)||!text(d.recipientName)||!Object.hasOwn(lenderChannels,d.channel)||!validDueDate(d.deliveredDate)||!text(d.deliveryReference)||
    !Array.isArray(d.documents)||!d.documents.length)return false;
  const seen=new Set();
  for(const row of d.documents){
    if(!row||!id(row.itemId)||seen.has(row.itemId)||!text(row.documentName)||!text(row.ownerName)||!pin(row.request)||!pin(row.completion)||
      row.completion.revision<=row.request.revision||!validDueDate(row.completedDate)||row.completedDate>d.deliveredDate||!validCollectionEvidence(row.evidence))return false;
    seen.add(row.itemId);
  }
  return true;
}
export function validPacketChange(e){
  const d=e?.data;
  if(e?.action==='deliver_packet')return validDelivery(d)&&d.packetId===e.id;
  return Boolean(e?.action==='void_packet_observation'&&d&&id(d.packetId)&&sha(d.packetSha256)&&text(d.reason)&&text(d.sourceReference));
}
export function validPacketList(p){
  if(!p||!Array.isArray(p.items)||p.count!==p.items.length)return false;
  const seen=new Set();
  for(const r of p.items){
    if(!validDelivery(r)||seen.has(r.packetId)||!pin(r.receipt)||r.receipt.id!==r.packetId||!text(r.actor)||!Number.isFinite(Date.parse(r.createdAt)))return false;
    seen.add(r.packetId);
    if(r.status==='recorded'&&r.voided===null)continue;
    const v=r.voided;
    if(r.status!=='voided'||!v||!text(v.reason)||!text(v.sourceReference)||!text(v.actor)||!Number.isFinite(Date.parse(v.createdAt))||!pin(v.event)||v.event.revision<=r.receipt.revision)return false;
  }
  return true;
}
export function lenderPacketCommand(report,form,documentsReadable){
  if(!report.case||!(form.packetId?report.canVoidPacketObservation:report.canDeliverPacket))throw Error('Reopen this mortgage case to review delivery access.');
  const head={expectedRevision:report.revision,expectedSha256:report.sha256};
  if(form.packetId){
    const p=report.packets.items.find(r=>r.packetId===form.packetId);
    if(p?.status!=='recorded')throw Error('Select a current delivery observation.');
    if(report.packetsWithDocumentIssues?.includes(p.packetId))throw Error('This delivery is cited by a lender document issue.');
    return {...head,action:'void_packet_observation',packetId:p.packetId,packetSha256:p.receipt.sha256,
      reason:collectionText(form.reason,500,'the void reason'),sourceReference:collectionText(form.sourceReference,200,'the correction source')};
  }
  const checklist=report.documentChecklist;
  if(!Array.isArray(form.documents)||!form.documents.length)throw Error('Select at least one completed lender document.');
  if(!validDueDate(form.deliveredDate)||form.deliveredDate>checklist.asOfDate)throw Error('Use the actual delivery date through today.');
  if(!Object.hasOwn(lenderChannels,form.channel))throw Error('Choose the observed delivery channel.');
  const byId=new Map(checklist.items.map(r=>[r.itemId,r])),seen=new Set();
  const documents=form.documents.map(ref=>{
    const r=byId.get(ref.itemId);
    if(!r||seen.has(r.itemId)||r.status!=='completed'||r.completion?.event.sha256!==ref.completionSha256)throw Error('Reselect the current completed document version.');
    if(r.completion.evidence.kind==='job_document'&&!documentsReadable)throw Error('Document read access is required for this file.');
    if(r.completion.completedDate>form.deliveredDate)throw Error('Delivery cannot precede receipt of a selected document.');
    seen.add(r.itemId);return {itemId:r.itemId,completionSha256:r.completion.event.sha256};
  });
  return {...head,action:'deliver_packet',recipientName:collectionText(form.recipientName,200,'the named lender recipient'),channel:form.channel,
    deliveredDate:form.deliveredDate,deliveryReference:collectionText(form.deliveryReference,200,'the delivery reference'),documents};
}
export function verifyPacketSource(p,events){
  const completed=new Map(),documentFacts=new Map(),deliveries=new Map(),voided=new Map();
  for(const e of events){
    const d=e.data;
    if(e.action==='request_document')documentFacts.set(d.itemId,{documentName:d.documentName,ownerName:d.ownerName,request:pinEvent(e)});
    if(e.action==='revise_document_request'){
      const r=documentFacts.get(d.itemId);if(!r)return false;r.ownerName=d.ownerName;r.request=pinEvent(e);
    }
    if(['complete_document','correct_lender_document'].includes(e.action))completed.set(e.sha256,{itemId:d.itemId,...documentFacts.get(d.itemId),completion:pinEvent(e),completedDate:d.completedDate??d.correctedDate,evidence:d.evidence});
    if(e.action==='deliver_packet'){
      if(!validPacketChange(e)||d.documents.some(row=>!same(completed.get(row.completion.sha256),row)))return false;
      deliveries.set(e.id,e);
    }
    if(e.action==='void_packet_observation'){
      if(deliveries.get(d.packetId)?.sha256!==d.packetSha256||voided.has(d.packetId))return false;voided.set(d.packetId,e);
    }
  }
  if(!p)return deliveries.size===0;
  if(!validPacketList(p)||p.count!==deliveries.size)return false;
  return p.items.every(r=>{
    const e=deliveries.get(r.packetId),v=voided.get(r.packetId);
    return e&&Object.keys(e.data).every(k=>same(e.data[k],r[k]))&&same(r.receipt,pinEvent(e))&&r.actor===e.actor&&r.createdAt===e.createdAt&&
      (v?r.voided&&r.voided.reason===v.data.reason&&r.voided.sourceReference===v.data.sourceReference&&r.voided.actor===v.actor&&
        r.voided.createdAt===v.createdAt&&same(r.voided.event,pinEvent(v)):r.voided===null);
  });
}
