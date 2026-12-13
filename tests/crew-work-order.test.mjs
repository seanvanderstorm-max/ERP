import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handoffReportHash} from '../src/lib/claim-handoff.mjs';
import {crewOrderFields,verifyCrewWorkOrder} from '../src/lib/crew-work-order.mjs';

const job={id:'job',branchId:'branch',propertyId:'property',number:'S-12',revision:4,state:'ready'};
const ticket={id:'ticket',jobId:job.id,number:3,revision:2,latestSha256:'a'.repeat(64),status:'open',effectivePriority:'urgent',intake:{values:{subject:'Leak above patio'}}};
const workOrder={jobNumber:job.number,ticketNumber:3,subject:ticket.intake.values.subject,status:'open',effectivePriority:'urgent',
  serviceAddress:{addressLine1:'25 Hill Rd',city:'Austin',stateCode:'TX',postalCode:'78701'},assignedTechnician:null,
  visitOn:null,visitWindow:null,onHold:true,entry:null,parking:null,authorizedScope:null};
const binding={jobId:job.id,ticketId:ticket.id,branchId:job.branchId,ticketRevision:2,ticketSha256:ticket.latestSha256,
  jobRevision:4,propertyId:job.propertyId,propertyRevision:1};
async function wrap(sheet=workOrder,b=binding){return {workOrder:sheet,binding:b,sha256:await handoffReportHash({workOrder:sheet,binding:b})};}
test('crew copy distinguishes unscheduled, unassigned, held and scope awaiting approval and displays only the printable fields',async()=>{
  const r=await wrap();
  assert.equal(await verifyCrewWorkOrder(r,job,ticket),r);
  const rows=new Map(crewOrderFields(r.workOrder));
  assert.equal(rows.get('Service address'),'25 Hill Rd, Austin, TX 78701');
  assert.equal(rows.get('Weather hold'),'On hold');
  assert.equal(rows.get('Visit'),'Unscheduled');
  assert.equal(rows.get('Authorized work'),'No approved repair scope recorded');
  const approved={...workOrder,authorizedScope:{area:'West eave',work:'Repair flashing',targetOn:'2026-11-21'}};
  assert.equal(new Map(crewOrderFields((await verifyCrewWorkOrder(await wrap(approved),job,ticket)).workOrder)).get('Authorized work'),'Repair flashing');
});
test('changed address bytes, source pins, stale ticket and unexpected private fields fail verification',async()=>{
  const r=await wrap();
  await assert.rejects(verifyCrewWorkOrder({...r,workOrder:{...workOrder,serviceAddress:{...workOrder.serviceAddress,city:'Changed'}}},job,ticket));
  await assert.rejects(verifyCrewWorkOrder(await wrap(workOrder,{...binding,propertyId:'elsewhere'}),job,ticket));
  await assert.rejects(verifyCrewWorkOrder(await wrap({...workOrder,privateNotes:'private'}),job,ticket));
  await assert.rejects(verifyCrewWorkOrder(await wrap({...workOrder,serviceAddress:{...workOrder.serviceAddress,gateCode:'private'}}),job,ticket));
  await assert.rejects(verifyCrewWorkOrder(r,job,{...ticket,revision:3}),e=>e.status===409);
  await assert.rejects(verifyCrewWorkOrder(r,{...job,state:'archived'},ticket));
});
