import type {PoolClient} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import type {V} from '../claims/amendment-base.js';
import {collectionCaseAccess,collectionRead} from './case-access.js';
import {depreciationHistory,depreciationTable,fileCorrupt} from './depreciation-file.js';
import {caseTable,mortgageHistory} from './mortgage-case.js';
import {caseCorrupt} from './mortgage-errors.js';

function mortgageActions(record:V):V[] {
  const base={kind:'mortgage_case',jobId:record.jobId,claimId:record.claimId,recordId:record.caseId,amountCents:null};
  const rows:V[]=[];
  for(const item of record.documentChecklist?.items??[]) {
    if(!item.dueDate||item.status==='completed')continue;
    const issue=item.issues?.find((notice:V)=>notice.status==='open');
    rows.push({...base,actionKind:'mortgage_document',actionId:item.itemId,source:issue?.notice??item.request,
      dueDate:item.dueDate,ownerName:item.ownerName,title:issue?'Correct '+item.documentName:item.documentName,
      sourceReference:issue?.sourceReference??item.latestRevision?.sourceReference??item.sourceReference});
  }
  for(const appointment of record.inspections?.items??[]) {
    if(appointment.status!=='scheduled')continue;
    rows.push({...base,actionKind:'mortgage_inspection',actionId:appointment.inspectionId,source:appointment.appointment,
      dueDate:appointment.scheduledDate,ownerName:appointment.inspectorName,title:appointment.inspectionReference,sourceReference:appointment.sourceReference});
  }
  return rows;
}

function depreciationActions(file:V):V[] {
  const base={kind:'depreciation',jobId:file.jobId,claimId:file.claimId,recordId:file.fileId,ownerName:null};
  const rows:V[]=[],deadline=file.filingDeadline?.current;
  if(deadline&&!file.filings?.current)rows.push({...base,actionKind:'depreciation_deadline',actionId:file.fileId,source:deadline.event,
    dueDate:deadline.deadlineDate,title:'File depreciation request',sourceReference:deadline.sourceReference,amountCents:null});
  for(const item of file.deficiencies?.items??[]) {
    if(item.status!=='open'||!item.dueDate)continue;
    rows.push({...base,actionKind:'depreciation_deficiency',actionId:item.deficiencyId,source:item.event,dueDate:item.dueDate,
      title:item.itemName,sourceReference:item.carrierReference,amountCents:item.amountCents});
  }
  return rows;
}

/** Current outstanding source actions. The caller compares their stated dates with its chosen business day. */
export async function claimCollectionQueueSources(c:PoolClient,now:RequestContext,job:V,_asOfDate:string):Promise<V[]> {
  requireGrant(now,'jobs:read',job.branchId);
  requireGrant(now,'claims:read',job.branchId);
  requireGrant(now,collectionRead,job.branchId);
  const keys=[now.tenantId,now.entityId,job.branchId,job.id];
  const where=' WHERE tenant_id=$1 AND entity_id=$2 AND branch_id=$3 AND job_id=$4 AND revision=1';
  const {rows}=await c.query('SELECT claim_id,case_id AS record_id,true AS mortgage FROM '+caseTable+where+
    ' UNION ALL SELECT claim_id,file_id AS record_id,false AS mortgage FROM '+depreciationTable+where+' ORDER BY claim_id,record_id',keys);
  const actions:V[]=[],verifiedClaims=new Set<string>();
  for(const row of rows) {
    if(!verifiedClaims.has(row.claim_id)) {
      const authorized=await collectionCaseAccess(c,now,row.claim_id);
      if(authorized.job.id!==job.id||authorized.job.branchId!==job.branchId)return caseCorrupt();
      verifiedClaims.add(row.claim_id);
    }
    if(row.mortgage) {
      const {record}=await mortgageHistory(c,row.claim_id,row.record_id);
      if(!record||record.jobId!==job.id||record.branchId!==job.branchId)return caseCorrupt();
      actions.push(...mortgageActions(record));
    }else{
      const {file}=await depreciationHistory(c,row.claim_id);
      if(!file||file.fileId!==row.record_id||file.jobId!==job.id||file.branchId!==job.branchId)return fileCorrupt();
      actions.push(...depreciationActions(file));
    }
  }
  return actions;
}
