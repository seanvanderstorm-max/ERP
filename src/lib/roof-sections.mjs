import {handoffReportHash} from './claim-handoff.mjs';

const uuid=value=>typeof value==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value);
const hash=value=>typeof value==='string'&&/^[a-f\d]{64}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const invalid=()=>{throw Error('The roof section record could not be verified. Refresh and try again.');};

export async function verifySectionEvent(event,sectionId){
  if(!event||!uuid(event.id)||event.sectionId!==sectionId||!uuid(event.jobId)||!positive(event.revision)||
    !hash(event.sha256)||(event.revision===1?event.previousSha256!==null:!hash(event.previousSha256)))invalid();
  const {sha256,...source}=event;
  if(await handoffReportHash(source)!==sha256)invalid();
  return event;
}
export async function verifySection(section,job){
  if(!section||section.customerId!==job.customerId)invalid();
  return verifySectionForProperty(section,job.branchId,job.propertyId);
}
export async function verifySectionForProperty(section,branchId,propertyId){
  if(!section||!uuid(section.id)||!uuid(section.customerId)||!uuid(branchId)||!uuid(propertyId)||
    section.branchId!==branchId||section.propertyId!==propertyId||!positive(section.number)||!positive(section.revision)||
    section.intake?.kind!=='register'||section.intake.revision!==1||section.intake.jobId!==section.originJobId||
    section.current?.revision!==section.revision||section.current.sha256!==section.latestSha256)invalid();
  await verifySectionEvent(section.intake,section.id);
  if(section.revision!==1)await verifySectionEvent(section.current,section.id);
  else if(section.current.sha256!==section.intake.sha256)invalid();
  return section;
}
export async function verifySectionHistory(page,section,last){
  let revision=last?last.revision-1:section.revision,digest=last?last.previousSha256:section.latestSha256;
  if(!Array.isArray(page?.items)||!page.items.length)invalid();
  for(const event of page.items){
    if(event.revision!==revision||event.sha256!==digest)invalid();
    await verifySectionEvent(event,section.id);
    revision--;digest=event.previousSha256;
  }
  if(page.nextBeforeRevision!==(revision?revision+1:null))invalid();
  return page;
}
