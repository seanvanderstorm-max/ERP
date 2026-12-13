import {confirmDispatchScope} from './service-dispatch.mjs';
import {verifySection,verifySectionEvent,verifySectionForProperty} from './roof-sections.mjs';

const uuid=id=>typeof id==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id);
const invalid=()=>{throw Error('The selected source entry could not be verified. Return to the report and reopen the entry.');};

export async function readSectionSource(api,ctx,selection,signal){
  const {viewJobId,sectionId,propertyId,branchId,customerId,sourceEventId,sourceJobId,sourceSha256}=selection;
  if(![viewJobId,sectionId,propertyId,branchId,sourceEventId,sourceJobId].every(uuid)||
      typeof sourceSha256!=='string'||!/^[a-f0-9]{64}$/.test(sourceSha256))invalid();
  if(!ctx.branchIds.includes(branchId)){
    const error=Error('Your access to this property changed. Reopen the report.');error.status=403;throw error;
  }
  await confirmDispatchScope(api,ctx,signal);
  const base='/v1/jobs/'+viewJobId+'/roof-sections';
  const {section,event}=await api.request(base+'/'+sectionId+'/events/'+sourceEventId+'?expectedSha256='+sourceSha256,{signal});
  if(section?.id!==sectionId||event?.id!==sourceEventId||event?.jobId!==sourceJobId||event?.sha256!==sourceSha256)invalid();
  if(customerId==null)await verifySectionForProperty(section,branchId,propertyId);
  else await verifySection(section,{branchId,propertyId,customerId});
  await verifySectionEvent(event,sectionId);
  if(event.revision>section.revision||(event.revision===1&&event.sha256!==section.intake.sha256)||
      (event.revision===section.revision&&event.sha256!==section.latestSha256)||
      !/^[a-z][a-z0-9_]*$/.test(event.kind)||!event.values||typeof event.values!=='object'||Array.isArray(event.values))invalid();
  const {form}=await api.request(base+'/forms/'+event.kind,{signal});
  if(form?.kind!==event.kind||!form.title||!Array.isArray(form.fields))invalid();
  const labels=new Map(form.fields.map(field=>[field.key,field.label]));
  if(labels.size!==form.fields.length||Object.keys(event.values).some(key=>!labels.get(key)))invalid();
  const fields=form.fields.filter(field=>Object.hasOwn(event.values,field.key)).map(field=>{
    const value=event.values[field.key];
    if(typeof value!=='string'&&!Number.isFinite(value))invalid();
    return {key:field.key,label:field.label,value};
  });
  await confirmDispatchScope(api,ctx,signal);
  return {section,event,title:form.title,fields};
}
