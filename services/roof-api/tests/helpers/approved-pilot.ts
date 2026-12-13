import {randomUUID} from 'node:crypto';import {warehouseFrom} from './warehouse.js';import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../scripts/provision-identity.js';
import {pilotCommand,pilotAreas} from '../../src/company-start/pilot-decisions.js';import {branchAId} from './principals.js';
import {recordPilotAuthorization,type PilotAuthorizationChecklist} from '../../src/company-start/pilot-authorization.js';
import type {RequestContext} from '../../src/auth/context.js';import type {ScannerQualification,ScannerStatus} from '../../src/documents/service.js';
export function testScannerAssessment(status:ScannerStatus='available',identity='a'.repeat(64)):ScannerQualification{
 return {status,identity:status==='available'?identity:null};
}
export async function approvePilotCompanyData(db:Parameters<typeof warehouseFrom>[0],writer:RequestContext,reviewer:RequestContext){
 const checklist:PilotAuthorizationChecklist={pilot_scope:{approved:true,evidenceRef:'synthetic/pilot-scope'},
  accounting_authority:{approved:true,evidenceRef:'synthetic/accounting-authority'},
  operating_policies:{approved:true,evidenceRef:'synthetic/operating-policies'},
  scanner_qualification:{approved:true,evidenceRef:'synthetic/real-engine-qualification'}};
 const scanner=testScannerAssessment(),prepared=await recordPilotAuthorization(db.pool,writer,branchAId,{action:'prepare',revision:0,requestId:randomUUID(),checklist,
  note:'Synthetic-only business approvals for automated verification.'},scanner);
 return recordPilotAuthorization(db.pool,reviewer,branchAId,{action:'review',revision:prepared.revision,requestId:randomUUID(),
  preparedSha256:prepared.sha256,decision:'approved',note:'Independent synthetic reviewer authorization.'},scanner);
}
export async function approvedPilot(db:Parameters<typeof warehouseFrom>[0]){
 const f=await warehouseFrom(db);try{const grants=[...operatingGrants,...optionalOperatingGrants];const member=async(subject:string)=>{const m=await provisionMembership(db.owner,{issuer:'https://synthetic.invalid',subject,tenantId:f.admin.tenantId,entityId:f.admin.entityId,branchIds:f.admin.branchIds,grants,operator:'pilot-rehearsal',reason:'Isolated packet verification'});return {...f.admin,subject:m.id,grants};};
 const writer=await member('pilot-preparer'),reviewer=await member('pilot-controller');
 await approvePilotCompanyData(db,writer,reviewer);
 for(const area of pilotAreas){const s=await pilotCommand(db.pool,writer,branchAId,{action:'prepare',area,revision:0,requestId:randomUUID(),mode:'rehearsal',evidence:'Rehearsal case '+area,note:'Verified synthetic source records.'},testScannerAssessment());
 await pilotCommand(db.pool,reviewer,branchAId,{action:'review',area,revision:1,requestId:randomUUID(),preparedSha256:s.sha256,decision:'approved',note:'Rehearsal evidence independently reviewed.'},testScannerAssessment());}
 return {...f,writer,pilotReviewer:reviewer};}catch(e){await f.close();throw e;}}
