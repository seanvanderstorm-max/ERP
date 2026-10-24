import {createRecord} from '../../src/commands/receipt.js';
import {crmCommand} from '../../src/crm/service.js';
import {inspectionCommand} from '../../src/inspections/service.js';
import {provisionMembership,operatingGrants} from '../../scripts/provision-identity.js';
import {tenantAWriter,branchAId} from './principals.js';
import type {Pool} from 'pg';
export async function inspectionFixture(db:{pool:Pool;owner:Pool}){
 const ctx={...tenantAWriter,grants:[...operatingGrants]};
 const customer=(await createRecord(db.pool,ctx,{kind:'customers',key:'inspection-fixture-c',payload:{displayName:'Synthetic field customer'}})).result.record;
 const property=(await createRecord(db.pool,ctx,{kind:'properties',key:'inspection-fixture-p',payload:{customerId:customer.id,addressLine1:'20 Synthetic Inspection Lane',city:'Austin',stateCode:'TX',postalCode:'78701'}})).result.record;
 const member=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject:'Synthetic field inspector',tenantId:ctx.tenantId,entityId:ctx.entityId,branchIds:[branchAId],grants:[...operatingGrants],operator:'test',reason:'Synthetic inspection evidence fixture'});
 const lead=(await crmCommand(db.pool,ctx,'create',{title:'Qualified field inquiry',source:'Referral',branchId:branchAId,customerId:customer.id,propertyId:property.id,ownerId:member.id,stageCode:'qualified',qualificationNote:'Inspection requested'},'inspection-fixture-lead')).result.record;
 const input={leadId:lead.id,inspectorId:member.id,title:'Synthetic roof inspection',scheduledAt:'2026-10-20T15:00:00Z',timeZone:'America/Chicago'};
 const inspection=(await inspectionCommand(db.pool,ctx,'create',input,'inspection-fixture-create')).result.record;
 const answers=Object.fromEntries(inspection.checklistSnapshot.items.map((i:any)=>[i.key,{state:'observed',note:'Ground observation'}]));
 const findings={roofCovering:'asphalt_shingle',condition:'fair',observations:'Ground observations recorded',customerStatements:'Customer reports staining',accessNotes:'Ground inspection',measurementNotes:'No verified takeoff',measurements:[]};
 return {ctx,customer,property,member,lead,input,inspection,answers,findings};
}
