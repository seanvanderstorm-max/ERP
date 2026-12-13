import {encodeBulkCsv} from './bulk-csv.mjs';
import {filterRepeatedReceiptReview} from './receipt-overlap-review.mjs';

const limits='Advisory historical results. Batches were checked separately; results can change. A possible match does not prove a duplicate, and no visible match does not mean a record is new or safe to import. Source account identity is unverified.';

/** Build a private report only from a complete, validated review. */
export function receiptReviewReport({kind,tenantId,entityId,completedAt,exportedAt,rows},format,selection='all',repeatedOnly=false){
 if(!['customers','properties','jobs'].includes(kind)||typeof tenantId!=='string'||typeof entityId!=='string'||!tenantId||!entityId||!Number.isFinite(Date.parse(completedAt))||!Number.isFinite(Date.parse(exportedAt))||!Array.isArray(rows)||!rows.length||rows.length>10000||rows.some(row=>!Number.isSafeInteger(row?.row)||row.row<2||typeof row.sourceId!=='string'||!row.sourceId.trim()||row.sourceId.length>512||row.sourceId.includes('\0')||!row.sourceId.isWellFormed()||!['possible_match','no_visible_match'].includes(row.status)))throw Error('The completed review could not be exported.');
 if(!['all','possible_match','no_visible_match'].includes(selection))throw Error('The report selection is not supported.');
 if(typeof repeatedOnly!=='boolean')throw Error('The report selection is not supported.');
 const byStatus=selection==='all'?rows:rows.filter(row=>row.status===selection);
 const selected=repeatedOnly?filterRepeatedReceiptReview(byStatus,rows):byStatus;
 if(!selected.length)throw Error('No rows match this report selection.');
 if(repeatedOnly){
  const notice=limits+' This partial report includes only rows with original IDs repeated in the reviewed CSV and matching the selected status; other rows are omitted. Repetition does not prove a duplicate record.';
  const report={format:'roofus-advisory-import-review-repeated-subset-v1',kind,tenantId,entityId,completedAt,exportedAt,timeSource:'device_clock',limitations:notice,selection,repeatedOnly:true,includedCount:selected.length,totalReviewed:rows.length,rows:selected.map(({row,sourceId,status})=>({row,sourceId,status}))};
  if(format==='json')return JSON.stringify(report,null,2)+'\n';
  if(format==='csv')return encodeBulkCsv(['review_completed_at','exported_at','time_source','record_type','tenant_id','entity_id','selection','repeated_only','included_count','total_reviewed','csv_row','source_id','advisory_status','advisory_notice'],report.rows.map(row=>[completedAt,exportedAt,'device_clock',kind,tenantId,entityId,selection,'true',String(selected.length),String(rows.length),String(row.row),row.sourceId,row.status,notice]));
  throw Error('The report format is not supported.');
 }
 const subset=selection!=='all',notice=subset?limits+' This is a partial report containing only the selected results; other reviewed rows are omitted.':limits;
 const report={format:subset?'roofus-advisory-import-review-subset-v1':'roofus-advisory-import-review-v1',kind,tenantId,entityId,completedAt,exportedAt,timeSource:'device_clock',limitations:notice,...(subset?{selection,includedCount:selected.length,totalReviewed:rows.length}:{}),rows:selected.map(({row,sourceId,status})=>({row,sourceId,status}))};
 if(format==='json')return JSON.stringify(report,null,2)+'\n';
 if(format==='csv')return subset?encodeBulkCsv(['review_completed_at','exported_at','time_source','record_type','tenant_id','entity_id','selection','included_count','total_reviewed','csv_row','source_id','advisory_status','advisory_notice'],report.rows.map(row=>[completedAt,exportedAt,'device_clock',kind,tenantId,entityId,selection,String(selected.length),String(rows.length),String(row.row),row.sourceId,row.status,notice])):encodeBulkCsv(['review_completed_at','exported_at','time_source','record_type','tenant_id','entity_id','csv_row','source_id','advisory_status','advisory_notice'],report.rows.map(row=>[completedAt,exportedAt,'device_clock',kind,tenantId,entityId,String(row.row),row.sourceId,row.status,limits]));
 throw Error('The report format is not supported.');
}
