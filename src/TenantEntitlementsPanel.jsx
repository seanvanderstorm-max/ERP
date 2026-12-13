import React,{useEffect,useState} from 'react';
import {RefreshCw,ShieldCheck} from 'lucide-react';

const label={not_configured:'Not configured',enabled:'Enabled',disabled:'Disabled',scheduled:'Scheduled',expired:'Expired'};
const RETENTION_CSV_SIZE_GUIDANCE='Files larger than 16 MiB are rejected before the browser reads them. A file exactly 16 MiB is allowed.';
const RETENTION_CSV_SIZE_LIMIT_LABEL=/Files larger than (.+?) are rejected/.exec(RETENTION_CSV_SIZE_GUIDANCE)?.[1]??'16 MiB';
const MAX_RETENTION_CSV_BYTES=Number(RETENTION_CSV_SIZE_LIMIT_LABEL.split(' ')[0])*1024*1024;
function csvCell(value){
  const text=value==null?'':String(value);
  const safe=/^[\s\p{Cf}]*[=+\-@]/u.test(text)?`'${text}`:text;
  return `"${safe.replaceAll('"','""')}"`;
}
const compareOrdinal=(left,right)=>left<right?-1:left>right?1:0;
function parseRetentionCsvRows(text){
  const rows=[];let fields=[],value='',quoted=false,closed=false,fieldQuoted=false;
  const pushField=()=>{if(!fieldQuoted)throw new Error('Retention CSV fields must use canonical quoting.');fields.push(value);value='';closed=false;fieldQuoted=false;};
  const pushRow=()=>{if(fields.length===0&&value===''&&!fieldQuoted&&!closed){rows.push(['']);return;}pushField();rows.push(fields);fields=[];};
  for(let index=0;index<text.length;index++){
    const character=text[index];
    if(quoted){
      if(character==='"'){
        if(text[index+1]==='"'){value+='"';index++;}
        else{quoted=false;closed=true;}
      }else value+=character;
      continue;
    }
    if(closed){
      if(character===',')pushField();
      else if(character==='\r'&&text[index+1]==='\n'){pushRow();index++;}
      else throw new Error('Malformed CSV quoting.');
      continue;
    }
    if(character==='"'){
      if(value.length)throw new Error('Malformed CSV quoting.');
      quoted=true;fieldQuoted=true;
    }else if(character===',')pushField();
    else if(character==='\r'&&text[index+1]==='\n'){pushRow();index++;}
    else if(character==='\r'||character==='\n')throw new Error('Unsupported CSV line ending.');
    else value+=character;
  }
  if(quoted)throw new Error('Unclosed CSV field.');
  pushRow();
  return rows;
}
function retentionCsvCountSection(rows,title,headers,keyIsValid){
  const titleIndexes=rows.map((row,index)=>row.length===1&&row[0]===title?index:-1).filter(index=>index>=0);
  if(titleIndexes.length!==1)throw new Error('A retention branch summary is missing or ambiguous.');
  const start=titleIndexes[0];
  if(!rows[start+1]||rows[start+1].length!==headers.length||!rows[start+1].every((field,index)=>field===headers[index]))
    throw new Error('A retention count summary has an unsupported header.');
  const counts=new Map();let priorBranchId=null,terminated=false;
  for(const row of rows.slice(start+2)){
    if(row.length===1&&row[0]===''){terminated=true;break;}
    if(row.length!==2||!keyIsValid(row[0])||!/^\d+$/.test(row[1])||!Number.isSafeInteger(Number(row[1]))||counts.has(row[0])||
      (priorBranchId!==null&&compareOrdinal(priorBranchId,row[0])>=0))throw new Error('A retention count summary row is invalid or out of order.');
    counts.set(row[0],Number(row[1]));priorBranchId=row[0];
  }
  if(!terminated)throw new Error('A retention branch summary is not terminated.');
  return counts;
}
function retentionCsvCountsMatch(expected,actual){
  return expected.size===actual.size&&Array.from(expected).every(([key,value])=>actual.get(key)===value);
}
function validateRetentionCsvDictionaries(rows){
  const sections=[
    ['CSV metadata definitions',['Field','Meaning']],['CSV summary definitions',['Section','Meaning']],
    ['CSV value types',['Field','Type']],['CSV column definitions',['Column','Meaning']]
  ];
  for(const [title,headers] of sections){
    const titles=rows.map((row,index)=>row.length===1&&row[0]===title?index:-1).filter(index=>index>=0);
    if(titles.length!==1||!rows[titles[0]+1]||rows[titles[0]+1].length!==headers.length||!rows[titles[0]+1].every((field,index)=>field===headers[index]))
      throw new Error('A retention CSV dictionary is missing or malformed.');
  }
  for(const [title,headers] of sections)retentionCsvDictionary(rows,title,headers);
  const requiredRows=[
    ['CSV schema version','Identifies the metadata, summary and detail layout for compatible parsers'],
    ['Branch IDs','Pipe-delimited branch identifiers included in each export'],
    ['Branch totals','Each entry counts once per associated authorized branch; cross-branch entries appear in each relevant total'],
    ['Held branch totals','Only entries under an active hold are counted; cross-branch entries appear in each associated authorized branch'],
    ['Spreadsheet safety','Formula-like values after Unicode whitespace or invisible format characters are prefixed with an apostrophe'],
    ['Empty value semantics','Blank means no value was recorded; it does not imply zero or false']
  ];
  for(const expected of requiredRows){
    const matches=rows.filter(row=>row.length===2&&row[0]===expected[0]&&row[1]===expected[1]);
    if(matches.length!==1)throw new Error('A retention CSV dictionary entry does not match its field contract.');
  }
}
function retentionCsvDictionary(rows,title,headers){
  const titleIndexes=rows.map((row,index)=>row.length===1&&row[0]===title?index:-1).filter(index=>index>=0);
  if(titleIndexes.length!==1)throw new Error('A retention CSV dictionary is missing or ambiguous.');
  const start=titleIndexes[0],end=rows.findIndex((row,index)=>index>start&&row.length===1&&row[0]==='');
  if(end<0||!rows[start+1]||rows[start+1].length!==headers.length||!rows[start+1].every((field,index)=>field===headers[index]))
    throw new Error('A retention CSV dictionary is incomplete.');
  const entries=rows.slice(start+2,end),dictionary=new Map();
  for(const row of entries){
    if(row.length!==2||!row[0]?.trim()||!row[1]?.trim()||dictionary.has(row[0]))throw new Error('A retention CSV dictionary entry is invalid or duplicated.');
    dictionary.set(row[0],row[1]);
  }
  return entries;
}
function validateRetentionCsvDetails(payload){
  const rows=parseRetentionCsvRows(payload);
  validateRetentionCsvDictionaries(rows);
  const formulaLeadingCell=/^[\s\p{Cf}]*[=+\-@]/u;
  if(rows.some(row=>row.some(value=>formulaLeadingCell.test(value))))throw new Error('The CSV contains a spreadsheet formula that is not neutralized.');
  const emptySemanticsRows=rows.filter(row=>row[0]==='Empty value semantics');
  if(emptySemanticsRows.length!==1||emptySemanticsRows[0][1]!=='Blank means no value was recorded; it does not imply zero or false')
    throw new Error('The CSV blank-value semantics are missing or unsupported.');
  const schemaDeclarations=rows.filter(row=>row[0]==='CSV schema version'&&/^roofus-retention-impact-csv-v\d+$/.test(row[1]??''));
  if(schemaDeclarations.length!==1||schemaDeclarations[0][1]!=='roofus-retention-impact-csv-v1')throw new Error('The CSV must declare exactly one supported schema version.');
  const header=['Export ID','Record kind','Captured at','Branch IDs','Active legal hold'];
  const matchingHeaders=rows.map((row,index)=>row.length===header.length&&row.every((field,column)=>field===header[column])?index:-1).filter(index=>index>=0);
  if(matchingHeaders.length!==1)throw new Error('The CSV detail header is missing or ambiguous.');
  const columnEntries=retentionCsvDictionary(rows,'CSV column definitions',['Column','Meaning']);
  const columnDictionary=new Map(columnEntries.map(([name,meaning])=>[name,meaning]));
  const expectedColumnMeanings=new Map([
    ['Export ID','Unique export-audit record identifier'],['Record kind','RoofUs data category included in the export'],
    ['Captured at','Time the export audit record was captured'],['Branch IDs','Pipe-delimited branch identifiers included in each export'],
    ['Active legal hold','Yes means active in this review; No means not active in this review']
  ]);
  const documentedDetailColumns=columnEntries.map(([name])=>name).filter(name=>expectedColumnMeanings.has(name));
  if(documentedDetailColumns.length!==header.length||documentedDetailColumns.some((name,index)=>name!==header[index])||
    header.some(name=>columnDictionary.get(name)!==expectedColumnMeanings.get(name)))
    throw new Error('The CSV detail columns do not match their documented names, order, and meanings.');
  const valueTypeEntries=retentionCsvDictionary(rows,'CSV value types',['Field','Type']);
  const valueTypes=new Map(valueTypeEntries);
  const expectedDetailTypes=new Map([
    ['Export ID','UUID'],['Record kind','Stable category identifier'],['Captured at','ISO 8601 UTC timestamp'],
    ['Branch IDs','Pipe-delimited UUID list'],['Active legal hold','Yes or No']
  ]);
  if(header.some(name=>valueTypes.get(name)!==expectedDetailTypes.get(name)))
    throw new Error('The CSV detail types do not match the supported schema.');
  const expectedMetadataTypes=new Map([
    ['CSV generated at','ISO 8601 UTC timestamp'],['Schedule version','Positive integer'],['Retention days','Positive integer'],
    ['Policy effective','ISO 8601 UTC timestamp'],['Report as of','ISO 8601 UTC timestamp'],['Snapshot captured','ISO 8601 UTC timestamp'],
    ['Affected entries','Nonnegative integer'],['Entries under active legal hold','Nonnegative integer'],['Branch IDs','Pipe-delimited UUID list']
  ]);
  if(Array.from(expectedMetadataTypes).some(([name,type])=>valueTypes.get(name)!==type))
    throw new Error('The CSV metadata types do not match the supported schema.');
  const headerIndex=matchingHeaders[0];
  const summarySectionStart=rows.findIndex(row=>row.length===1&&row[0]==='Affected entries by record kind');
  if(summarySectionStart<0)throw new Error('The CSV summary sections are missing.');
  const metadataFields=rows.slice(0,summarySectionStart);
  const metadataNames=metadataFields.map(row=>row[0]);
  if(metadataFields.some(row=>row.length!==2||!row[0]?.trim())||new Set(metadataNames).size!==metadataNames.length)
    throw new Error('The CSV metadata block contains malformed or duplicate fields.');
  const requiredMetadataOrder=['Report','CSV schema version','CSV generated at','Schedule version','Policy reference','Retention days',
    'Policy effective','Report as of','Snapshot captured','Authorized branch IDs','Report purpose','Record detail scope','Entry order',
    'Summary order','Affected entries','Entries under active legal hold'];
  const expectedMetadataNames=new Set(requiredMetadataOrder),declaredRequiredOrder=metadataNames.filter(name=>expectedMetadataNames.has(name));
  if(declaredRequiredOrder.length!==requiredMetadataOrder.length||declaredRequiredOrder.some((name,index)=>name!==requiredMetadataOrder[index]))
    throw new Error('Required CSV metadata fields are missing or out of order.');
  const summaryRows=rows.slice(0,summarySectionStart).filter(row=>row[0]==='Affected entries'&&row.length===2);
  if(summaryRows.length!==1||! /^(0|[1-9]\d*)$/.test(summaryRows[0][1]??'')||!Number.isSafeInteger(Number(summaryRows[0][1])))
    throw new Error('The CSV affected-entry total is invalid or exceeds the safe integer range.');
  const summaryCount=summaryRows[0][1];
  const metadataEnd=rows.findIndex(row=>row[0]==='CSV metadata definitions');
  if(metadataEnd<0)throw new Error('The CSV metadata definitions are missing.');
  const metadataRows=rows.slice(0,metadataEnd),timestampPattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
  const requirePositiveMetadataInteger=name=>{
    const values=metadataRows.filter(row=>row[0]===name);
    if(values.length!==1||!/^\d+$/.test(values[0][1]??'')||Number(values[0][1])<1||!Number.isSafeInteger(Number(values[0][1])))
      throw new Error('A retention count or version is not a single positive safe integer.');
  };
  requirePositiveMetadataInteger('Schedule version');requirePositiveMetadataInteger('Retention days');
  const heldSummaryRows=metadataRows.filter(row=>row[0]==='Entries under active legal hold');
  if(heldSummaryRows.length!==1||! /^(0|[1-9]\d*)$/.test(heldSummaryRows[0][1]??'')||!Number.isSafeInteger(Number(heldSummaryRows[0][1])))
    throw new Error('The active-hold summary count is invalid or exceeds the safe integer range.');
  const purposeRows=metadataRows.filter(row=>row[0]==='Report purpose'),scopeDescriptionRows=metadataRows.filter(row=>row[0]==='Record detail scope');
  if(purposeRows.length!==1||purposeRows[0][1]!=='Review only; no records are removed'||scopeDescriptionRows.length!==1||
    scopeDescriptionRows[0][1]!=='Audit metadata only; customer, property and job export contents are not included')
    throw new Error('The CSV does not declare the supported review-only metadata scope.');
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const authorizedScopeRows=metadataRows.filter(row=>row[0]==='Authorized branch IDs');
  if(authorizedScopeRows.length!==1)throw new Error('The authorized branch scope is missing or ambiguous.');
  const authorizedBranchIds=authorizedScopeRows[0][1]?authorizedScopeRows[0][1].split('|'):[];
  if(authorizedBranchIds.some(branchId=>!uuid.test(branchId))||new Set(authorizedBranchIds).size!==authorizedBranchIds.length)
    throw new Error('The authorized branch scope contains invalid identifiers.');
  const authorizedBranches=new Set(authorizedBranchIds);
  const timestampNames=['CSV generated at','Policy effective','Report as of','Snapshot captured'];
  for(const name of timestampNames){
    const values=metadataRows.filter(row=>row[0]===name);
    if(values.length!==1||!timestampPattern.test(values[0][1]??'')||!Number.isFinite(Date.parse(values[0][1])))
      throw new Error('A retention metadata timestamp is missing or is not explicitly UTC.');
  }
  const detailRows=rows.slice(headerIndex+1),seenExportIds=new Set(),expectedBranchCounts=new Map(),expectedHeldBranchCounts=new Map(),expectedKindCounts=new Map(),expectedHeldKindCounts=new Map();
  let priorCapturedAt=null,priorExportId=null;
  for(const row of detailRows){
    if(row.length!==5||!uuid.test(row[0])||!row[1]||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(row[2])||
      (row[3]!==''&&!row[3].split('|').every(branchId=>uuid.test(branchId)))||!['Yes','No'].includes(row[4])||!Number.isFinite(Date.parse(row[2])))
      throw new Error('A retention detail row does not match the supported schema.');
    if(seenExportIds.has(row[0]))throw new Error('DUPLICATE_EXPORT_ID');
    seenExportIds.add(row[0]);
    const capturedAt=Date.parse(row[2]);
    if(priorCapturedAt!==null&&(capturedAt<priorCapturedAt||(capturedAt===priorCapturedAt&&compareOrdinal(priorExportId,row[0])>0)))
      throw new Error('Retention detail rows are not in the declared order.');
    priorCapturedAt=capturedAt;priorExportId=row[0];
    expectedKindCounts.set(row[1],(expectedKindCounts.get(row[1])??0)+1);
    if(row[4]==='Yes')expectedHeldKindCounts.set(row[1],(expectedHeldKindCounts.get(row[1])??0)+1);
    else if(!expectedHeldKindCounts.has(row[1]))expectedHeldKindCounts.set(row[1],0);
    const branchIds=row[3]?row[3].split('|'):[];
    if(new Set(branchIds).size!==branchIds.length||branchIds.some(branchId=>!authorizedBranches.has(branchId)))
      throw new Error('A retention detail row repeats or exceeds the authorized branch scope.');
    for(const branchId of branchIds){
      expectedBranchCounts.set(branchId,(expectedBranchCounts.get(branchId)??0)+1);
      if(row[4]==='Yes')expectedHeldBranchCounts.set(branchId,(expectedHeldBranchCounts.get(branchId)??0)+1);
      else if(!expectedHeldBranchCounts.has(branchId))expectedHeldBranchCounts.set(branchId,0);
    }
  }
  if(Number(summaryCount)!==detailRows.length)throw new Error('The affected-entry total does not match the detail rows.');
  const heldDetailCount=detailRows.filter(row=>row[4]==='Yes').length;
  if(Number(heldSummaryRows[0][1])!==heldDetailCount)throw new Error('The active-hold total does not match the detail rows.');
  const branchKeyIsValid=value=>/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const kindKeyIsValid=value=>value.length>0;
  const actualKindCounts=retentionCsvCountSection(rows,'Affected entries by record kind',['Record kind','Count'],kindKeyIsValid);
  const actualHeldKindCounts=retentionCsvCountSection(rows,'Entries with active legal hold by record kind',['Record kind','Held entry count'],kindKeyIsValid);
  if(!retentionCsvCountsMatch(expectedKindCounts,actualKindCounts)||!retentionCsvCountsMatch(expectedHeldKindCounts,actualHeldKindCounts))
    throw new Error('A record-kind summary does not match the detail rows.');
  const actualBranchCounts=retentionCsvCountSection(rows,'Affected entries by authorized branch',['Branch ID','Affected entry count'],branchKeyIsValid);
  const actualHeldBranchCounts=retentionCsvCountSection(rows,'Entries under active hold by authorized branch',['Branch ID','Held entry count'],branchKeyIsValid);
  if(!retentionCsvCountsMatch(expectedBranchCounts,actualBranchCounts)||!retentionCsvCountsMatch(expectedHeldBranchCounts,actualHeldBranchCounts))
    throw new Error('A retention branch summary does not match the detail rows.');
  if([...actualBranchCounts.keys(),...actualHeldBranchCounts.keys()].some(branchId=>!authorizedBranches.has(branchId)))
    throw new Error('A branch summary exceeds the declared authorized scope.');
  return {detailsCount:detailRows.length,heldDetailCount,metadataTimestampCount:timestampNames.length,branchSummariesVerified:true,branchScopeVerified:true,kindSummariesVerified:true,detailOrderVerified:true,reviewOnlyScopeVerified:true,formulaSafetyVerified:true,emptySemanticsVerified:true,dictionariesVerified:true,columnDictionaryVerified:true};
}
async function downloadRetentionImpactCsv(report){
  if(!report||report.items.length!==report.totalCount)return;
  const generatedAt=new Date().toISOString();
  const entriesByKind=report.items.reduce((counts,item)=>({...counts,[item.kind]:(counts[item.kind]??0)+1}),{});
  const heldEntriesByKind=report.items.reduce((counts,item)=>({...counts,[item.kind]:(counts[item.kind]??0)+(item.legalHoldActive?1:0)}),{});
  const entriesByBranch=report.items.reduce((counts,item)=>item.branchIds.reduce((next,branchId)=>({...next,[branchId]:(next[branchId]??0)+1}),counts),{});
  const heldEntriesByBranch=report.items.reduce((counts,item)=>item.branchIds.reduce((next,branchId)=>({...next,[branchId]:(next[branchId]??0)+(item.legalHoldActive?1:0)}),counts),{});
  const rows=[
    ['Report','RoofUs retention impact'],['CSV schema version','roofus-retention-impact-csv-v1'],['CSV generated at',generatedAt],['Schedule version',report.schedule.scheduleVersion],['Policy reference',report.schedule.policyReference],
    ['Retention days',report.schedule.retentionDays],['Policy effective',report.schedule.effectiveAt],['Report as of',report.asOf],
    ['Snapshot captured',report.snapshotAt],['Authorized branch IDs',report.scope.branchIds.join('|')],['Report purpose','Review only; no records are removed'],
    ['Record detail scope','Audit metadata only; customer, property and job export contents are not included'],
    ['Entry order','Oldest capture time first; export ID breaks ties'],['Summary order','Stable Unicode code-point order; same input produces the same CSV ordering across browser locales'],
    ['Affected entries',report.totalCount],['Entries under active legal hold',report.heldConflictCount],['Affected entries by record kind'],['Record kind','Count'],
    ...Object.entries(entriesByKind).sort(([left],[right])=>compareOrdinal(left,right)).map(([kind,count])=>[kind,count]),[],
    ['Entries with active legal hold by record kind'],['Record kind','Held entry count'],
    ...Object.entries(heldEntriesByKind).sort(([left],[right])=>compareOrdinal(left,right)).map(([kind,count])=>[kind,count]),[],
    ['Affected entries by authorized branch'],['Branch ID','Affected entry count'],
    ...Object.entries(entriesByBranch).sort(([left],[right])=>compareOrdinal(left,right)).map(([branchId,count])=>[branchId,count]),[],
    ['Entries under active hold by authorized branch'],['Branch ID','Held entry count'],
    ...Object.entries(heldEntriesByBranch).sort(([left],[right])=>compareOrdinal(left,right)).map(([branchId,count])=>[branchId,count]),[],
    ['CSV metadata definitions'],['Field','Meaning'],['Report','Identifies this export as a retention-impact review'],
    ['CSV schema version','Identifies the metadata, summary and detail layout for compatible parsers'],
    ['CSV generated at','UTC time this CSV file was generated'],['Schedule version','Retention schedule edition being reviewed'],
    ['Policy reference','Reference to the policy supporting the selected schedule'],['Retention days','Retention duration evaluated for this report'],
    ['Policy effective','Timestamp when the selected policy takes effect'],['Report as of','Time used to evaluate retention duration'],
    ['Snapshot captured','Stable data snapshot shared by all pages of this report'],
    ['Authorized branch IDs','Authorized branch scope represented by the report'],['Report purpose','Review only; no records are removed'],
    ['Record detail scope','Audit metadata only; exported customer and job contents are excluded'],
    ['Entry order','Detail rows sort oldest capture time first, then by export ID'],
    ['Summary order','Summary keys use fixed Unicode code-point order'],['Affected entries','Total number of detail rows in the complete report'],
    ['Entries under active legal hold','Number of affected detail rows currently protected by a hold'],[],
    ['CSV summary definitions'],['Section','Meaning'],
    ['Affected entries by record kind','Number of complete detail rows for each record category'],
    ['Entries with active legal hold by record kind','Affected detail rows under an active legal hold for each record category'],
    ['Affected entries by authorized branch','Affected detail rows associated with each authorized branch; a cross-branch row counts for each branch'],
    ['Entries under active hold by authorized branch','Affected detail rows under active hold for each authorized branch'],[],
    ['CSV value types'],['Field','Type'],['CSV generated at','ISO 8601 UTC timestamp'],['Schedule version','Positive integer'],
    ['Retention days','Positive integer'],['Policy effective','ISO 8601 UTC timestamp'],['Report as of','ISO 8601 UTC timestamp'],
    ['Snapshot captured','ISO 8601 UTC timestamp'],['Affected entries','Nonnegative integer'],
    ['Entries under active legal hold','Nonnegative integer'],['Branch IDs','Pipe-delimited UUID list'],
    ['Export ID','UUID'],['Record kind','Stable category identifier'],['Captured at','ISO 8601 UTC timestamp'],
    ['Active legal hold','Yes or No'],['Count','Nonnegative integer'],['Held entry count','Nonnegative integer'],[],
    ['CSV column definitions'],['Column','Meaning'],['Export ID','Unique export-audit record identifier'],
    ['Record kind','RoofUs data category included in the export'],['Captured at','Time the export audit record was captured'],
    ['Timestamp values','ISO 8601 in UTC; the Z suffix marks UTC'],
    ['Branch IDs','Pipe-delimited branch identifiers included in each export'],
    ['Branch totals','Each entry counts once per associated authorized branch; cross-branch entries appear in each relevant total'],
    ['Held branch totals','Only entries under an active hold are counted; cross-branch entries appear in each associated authorized branch'],
    ['Active legal hold','Yes means active in this review; No means not active in this review'],
    ['Spreadsheet safety','Formula-like values after Unicode whitespace or invisible format characters are prefixed with an apostrophe'],
    ['Empty value semantics','Blank means no value was recorded; it does not imply zero or false'],
    ['CSV payload SHA-256','SHA-256 of the UTF-8 CSV text above this row, excluding the BOM'],[],
    ['Export ID','Record kind','Captured at','Branch IDs','Active legal hold'],
    ...report.items.slice().sort((left,right)=>Date.parse(left.capturedAt)-Date.parse(right.capturedAt)||compareOrdinal(left.exportId,right.exportId))
      .map(item=>[item.exportId,item.kind,item.capturedAt,item.branchIds.join('|'),item.legalHoldActive?'Yes':'No'])
  ];
  const payload=rows.map(row=>row.map(csvCell).join(',')).join('\r\n');
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));
  const checksum=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  const content='\ufeff'+payload+'\r\n'+[csvCell('CSV payload SHA-256'),csvCell(checksum)].join(',');
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const generatedFileStamp=generatedAt.replace(/[-:.]/g,'');
  const anchor=document.createElement('a');anchor.href=url;anchor.download=`roofus-retention-impact-${new Date(report.asOf).toISOString().slice(0,10)}-${generatedFileStamp}.csv`;document.body.append(anchor);anchor.click();anchor.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

export default function TenantEntitlementsPanel({api}){
  const [data,setData]=useState(null),[session,setSession]=useState(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
  const [exportEvents,setExportEvents]=useState([]),[exportCursor,setExportCursor]=useState(null),[exportError,setExportError]=useState(''),[exportLoading,setExportLoading]=useState(false);
  const [holdEvents,setHoldEvents]=useState([]),[holdCursor,setHoldCursor]=useState(null),[holdError,setHoldError]=useState(''),[holdLoading,setHoldLoading]=useState(false),[holdDraft,setHoldDraft]=useState(null);
  const [retention,setRetention]=useState(null),[retentionCursor,setRetentionCursor]=useState(null),[retentionError,setRetentionError]=useState(''),[retentionLoading,setRetentionLoading]=useState(false),[retentionDraft,setRetentionDraft]=useState(null),[retentionImpact,setRetentionImpact]=useState(null),[retentionReviewScheduleId,setRetentionReviewScheduleId]=useState(''),[retentionRestarting,setRetentionRestarting]=useState(false);
  const [retentionCsvVerification,setRetentionCsvVerification]=useState(null);
  useEffect(()=>{
    let live=true;setLoading(true);setError('');
    Promise.all([api.tenantEntitlements(),api.session()]).then(([value,context])=>{if(live){setData(value);setSession(context);}})
      .catch(e=>{if(live)setError(e.message||'Workspace features could not be loaded.');})
      .finally(()=>{if(live)setLoading(false);});
    return()=>{live=false;};
  },[api,attempt]);
  const auditFeature=data?.features?.find(feature=>feature.code==='tenant.audit');
  const auditBlocked=['disabled','scheduled','expired'].includes(auditFeature?.state);
  async function loadExportHistory(more=false){
    setExportLoading(true);setExportError('');
    try{
      const page=await api.tenantExportAudit({limit:50,cursor:more?exportCursor:undefined});
      setExportEvents(current=>more?[...current,...page.events]:page.events);
      setExportCursor(page.nextCursor);
    }catch(e){setExportError(e.message||'Export history could not be loaded.');}
    finally{setExportLoading(false);}
  }
  async function loadHoldHistory(more=false){
    setHoldLoading(true);setHoldError('');
    try{
      const page=await api.tenantExportAuditHolds({limit:50,cursor:more?holdCursor:undefined});
      setHoldEvents(current=>more?[...current,...page.events]:page.events);setHoldCursor(page.nextCursor);
    }catch(e){setHoldError(e.message||'Legal-hold history could not be loaded.');}
    finally{setHoldLoading(false);}
  }
  function startHold(action,event){
    setHoldError('');setHoldDraft({action,exportId:event.exportId,holdId:event.holdId,expectedRevision:event.revision,reason:''});
  }
  async function submitHold(event){
    event.preventDefault();if(!holdDraft)return;
    setHoldLoading(true);setHoldError('');
    try{
      const command=holdDraft.action==='request'?{action:'request',exportId:holdDraft.exportId,reason:holdDraft.reason}:
        {action:holdDraft.action,holdId:holdDraft.holdId,expectedRevision:holdDraft.expectedRevision,reason:holdDraft.reason};
      await api.tenantExportAuditHold(command);setHoldDraft(null);await loadHoldHistory(false);
    }catch(e){setHoldError(e.message||'The legal-hold action could not be completed.');}
    finally{setHoldLoading(false);}
  }
  async function loadRetention(more=false){
    setRetentionLoading(true);setRetentionError('');
    try{
      const page=await api.tenantExportAuditRetention({limit:50,cursor:more?retentionCursor:undefined});
      setRetention(current=>({...page,events:more?[...(current?.events??[]),...page.events]:page.events}));setRetentionCursor(page.nextCursor);
    }catch(e){setRetentionError(e.message||'Retention schedule history could not be loaded.');}
    finally{setRetentionLoading(false);}
  }
  async function loadRetentionImpact(scheduleId,cursor,more=false){
    setRetentionReviewScheduleId(scheduleId);
    if(!more){setRetentionImpact(null);setRetentionCsvVerification(null);}
    setRetentionLoading(true);setRetentionError('');
    try{
      const priorPage=more&&retentionImpact?.schedule.scheduleId===scheduleId?retentionImpact:undefined;
      const page=await api.tenantExportAuditRetentionPreview({scheduleId,limit:100,cursor,snapshotAt:priorPage?.snapshotAt,priorPage});
      setRetentionImpact(current=>more&&current?.schedule.scheduleId===scheduleId?{...page,items:[...current.items,...page.items]}:page);
    }catch(e){
      if(more){setRetentionImpact(null);setRetentionError(`The incomplete retention-impact report was cleared. ${e.message||'Affected audit entries could not be verified.'}`);}
      else setRetentionError(e.message||'Affected export-audit entries could not be loaded.');
    }
    finally{setRetentionLoading(false);}
  }
  async function verifyRetentionCsv(file){
    if(file.size===0){
      setRetentionCsvVerification({status:'error',message:'The retention CSV is empty. The file was not read or uploaded.',filename:file.name,fileSizeBytes:file.size});
      return;
    }
    if(file.size>MAX_RETENTION_CSV_BYTES){
      setRetentionCsvVerification({status:'error',message:`Retention CSV is ${file.size.toLocaleString()} bytes and exceeds ${RETENTION_CSV_SIZE_LIMIT_LABEL}. The file was not read or uploaded.`,filename:file.name,fileSizeBytes:file.size});
      return;
    }
    setRetentionCsvVerification({status:'checking',message:'Checking retention CSV checksum…',filename:file.name,fileSizeBytes:file.size});
    try{
      let bytes;
      try{bytes=await file.arrayBuffer();}
      catch{throw new Error('The selected file could not be read. Choose it again or download a fresh copy.');}
      let content;
      try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{throw new Error('The CSV is not valid UTF-8 text.');}
      if((content.match(/"CSV payload SHA-256","/g)??[]).length!==2)
        throw new Error('The CSV must have one documented checksum definition and one final checksum trailer.');
      const checksumRow=/\r\n"CSV payload SHA-256","([0-9a-f]{64})"$/.exec(content);
      if(!content.includes('"CSV schema version","roofus-retention-impact-csv-v1"')||!checksumRow)
        throw new Error('The CSV is missing its supported schema or checksum.');
      const payload=content.slice(content.startsWith('\ufeff')?1:0,checksumRow.index);
      let digest;
      try{digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(payload));}
      catch{throw new Error('This browser could not calculate the CSV checksum. Use an up-to-date browser and try again.');}
      const actual=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      if(actual!==checksumRow[1])throw new Error('The CSV payload does not match its checksum.');
      const {detailsCount,heldDetailCount,metadataTimestampCount,branchSummariesVerified,branchScopeVerified,kindSummariesVerified,detailOrderVerified,reviewOnlyScopeVerified,formulaSafetyVerified,emptySemanticsVerified,dictionariesVerified,columnDictionaryVerified}=validateRetentionCsvDetails(payload);
      setRetentionCsvVerification({status:'verified',message:'Retention CSV checksum verified.',filename:file.name,fileSizeBytes:file.size,checksum:actual,detailsCount,heldDetailCount,metadataTimestampCount,branchSummariesVerified,branchScopeVerified,kindSummariesVerified,detailOrderVerified,reviewOnlyScopeVerified,formulaSafetyVerified,emptySemanticsVerified,dictionariesVerified,columnDictionaryVerified});
    }catch(error){
      const duplicateExportId=error instanceof Error&&error.message==='DUPLICATE_EXPORT_ID';
      const detail=duplicateExportId?'The report repeats an export-audit ID.':error instanceof Error?error.message:'The file could not be read.';
      setRetentionCsvVerification({status:'error',message:duplicateExportId?'CSV contains duplicate export IDs and cannot be verified.':'CSV checksum could not be verified; the file may be altered or unsupported.',detail,filename:file.name,fileSizeBytes:file.size});
    }
  }
  async function restartRetentionImpact(){
    if(!retentionReviewScheduleId||retentionLoading)return;
    setRetentionImpact(null);setRetentionRestarting(true);
    try{await loadRetentionImpact(retentionReviewScheduleId);}
    finally{setRetentionRestarting(false);}
  }
  function startRetention(action,schedule){
    setRetentionError('');setRetentionDraft({action,scheduleId:schedule?.scheduleId,expectedRevision:schedule?.revision,retentionDays:'',effectiveAt:'',policyReference:'',reason:''});
  }
  async function submitRetention(event){
    event.preventDefault();if(!retentionDraft)return;
    setRetentionLoading(true);setRetentionError('');
    try{
      const command=retentionDraft.action==='propose'?{
        action:'propose',retentionDays:Number(retentionDraft.retentionDays),effectiveAt:new Date(retentionDraft.effectiveAt).toISOString(),
        policyReference:retentionDraft.policyReference,supersedesScheduleId:retention?.activeSchedule?.scheduleId??null,reason:retentionDraft.reason
      }:{action:retentionDraft.action,scheduleId:retentionDraft.scheduleId,expectedRevision:retentionDraft.expectedRevision,reason:retentionDraft.reason};
      await api.tenantExportAuditRetentionCommand(command);setRetentionDraft(null);await loadRetention(false);
    }catch(e){setRetentionError(e.message||'The retention schedule could not be saved.');}
    finally{setRetentionLoading(false);}
  }
  const canRequestHold=session?.grants?.includes('tenant.audit:hold')===true;
  const canReviewHold=session?.grants?.includes('tenant.audit:review')===true;
  const holdLatest=[...holdEvents.reduce((latest,event)=>{if(!latest.has(event.holdId))latest.set(event.holdId,event);return latest;},new Map()).values()];
  const loadedRetentionHoldCount=retentionImpact?.items.filter(item=>item.legalHoldActive===true).length??0;
  const holdState=action=>({hold_requested:'Awaiting independent review',hold_approved:'Active hold',hold_rejected:'Request rejected',release_requested:'Awaiting release review',hold_released:'Released'}[action]??'Unknown state');
  return <section className="card padded tenant-entitlements" aria-labelledby="tenant-entitlements-title">
    <div className="section-head"><div><h2 id="tenant-entitlements-title">Workspace feature entitlements</h2><p>Review the feature set configured for this workspace.</p></div>
      <button className="button secondary" onClick={()=>setAttempt(v=>v+1)} disabled={loading}><RefreshCw size={15}/>Refresh</button></div>
    {loading?<p role="status">Loading workspace entitlements…</p>:error?<p className="error-note" role="alert">{error}</p>:<>
      <p className="tenant-entitlements-mode"><ShieldCheck size={16}/>{data.configuration==='configured'?'Entitlement settings are configured.':'No entitlement package has been assigned yet.'}</p>
      <p className="body-copy">Configured features are enforced on their mapped workflows. Features not yet configured keep the current access behavior. Your assigned permissions and branch scope remain required.</p>
      <p className="body-copy">Inventory feature access covers branch stock counts, inventory operations and inventory job-cost intake.</p>
      <p className="body-copy">Accounting feature access covers vendor bills, customer billing, cash, bank preparation and financial statements.</p>
      <p className="body-copy">Commercial feature access covers schedules of values, progress applications, retainage and WIP controller closeout.</p>
      <p className="body-copy">Service lifecycle access covers tickets, dispatch, roof sections, warranties, maintenance and agreements.</p>
      <p className="body-copy">Integration API access covers controlled bulk review and import workflows.</p>
      <p className="body-copy">Tenant export access covers authorized customer, property and job data exports.</p>
      <p className="body-copy">Tenant audit access shows export activity and page checksums without retaining exported records.</p>
      <div className="tenant-export-history">
        <div className="section-head"><div><h3>Export history</h3><p>See authorized export activity. Exported customer and job details are not stored here.</p></div>
          <button className="button secondary" onClick={()=>loadExportHistory(false)} disabled={loading||exportLoading||auditBlocked}>Load history</button></div>
        {auditBlocked?<p className="body-copy">Tenant audit history is not enabled for this workspace.</p>:null}
        {exportError?<p className="error-note" role="alert">{exportError}</p>:null}
        {exportEvents.length?<ul className="tenant-entitlements-list">{exportEvents.map(event=><li key={event.exportId}>
          <span><strong>{event.kind} export · {event.recordCount} records</strong><small>Actor {event.actorId.slice(0,8)} · {new Date(event.capturedAt).toLocaleString()}</small>
            {canRequestHold?<button className="button secondary" type="button" onClick={()=>startHold('request',event)}>Request legal hold</button>:null}</span>
          <small>Page SHA-256 {event.contentSha256.slice(0,12)}…</small>
        </li>)}</ul>:null}
        {exportCursor&&!auditBlocked?<button className="button secondary" onClick={()=>loadExportHistory(true)} disabled={exportLoading}>Load more history</button>:null}
        {!exportEvents.length&&!exportError&&!exportLoading&&!auditBlocked?<p className="body-copy">Load history to review recent export activity.</p>:null}
        {(canRequestHold||canReviewHold)?<div className="tenant-export-history">
          <div className="section-head"><div><h3>Legal holds</h3><p>Place a two-person hold on an export audit entry. Decisions are kept in an append-only history.</p></div>
            <button className="button secondary" type="button" onClick={()=>loadHoldHistory(false)} disabled={loading||holdLoading||auditBlocked}>Load legal holds</button></div>
          {holdError?<p className="error-note" role="alert">{holdError}</p>:null}
          {holdLatest.length?<ul className="tenant-entitlements-list">{holdLatest.map(item=><li key={item.holdId}>
            <span><strong>{holdState(item.action)} · {item.recordKind} export</strong><small>Requested by {item.actorId.slice(0,8)} · {new Date(item.exportCapturedAt).toLocaleString()}</small><small>{item.reason}</small></span>
            <span>{item.action==='hold_requested'&&canReviewHold?<><button className="button secondary" type="button" onClick={()=>startHold('approve',item)}>Approve</button> <button className="button secondary" type="button" onClick={()=>startHold('reject',item)}>Reject</button></>:null}
              {item.action==='hold_approved'&&canRequestHold?<button className="button secondary" type="button" onClick={()=>startHold('request_release',item)}>Request release</button>:null}
              {item.action==='release_requested'&&canReviewHold?<button className="button secondary" type="button" onClick={()=>startHold('release',item)}>Approve release</button>:null}</span>
          </li>)}</ul>:null}
          {holdCursor?<button className="button secondary" type="button" onClick={()=>loadHoldHistory(true)} disabled={holdLoading}>Load more hold history</button>:null}
          {!holdLatest.length&&!holdError&&!holdLoading?<p className="body-copy">Load legal holds to review current requests and decisions.</p>:null}
          {holdDraft?<form className="tenant-hold-form" onSubmit={submitHold}>
            <label htmlFor="tenant-hold-reason">Reason for {holdDraft.action.replaceAll('_',' ')}</label>
            <textarea id="tenant-hold-reason" minLength={10} maxLength={1000} required value={holdDraft.reason} onChange={event=>setHoldDraft(current=>({...current,reason:event.target.value}))} />
            <div><button className="button primary" type="submit" disabled={holdLoading||holdDraft.reason.trim().length<10}>{holdLoading?'Saving…':'Record decision'}</button> <button className="button secondary" type="button" onClick={()=>setHoldDraft(null)} disabled={holdLoading}>Cancel</button></div>
          </form>:null}
          <div className="tenant-export-history">
            <div className="section-head"><div><h3>Retention schedule</h3><p>Record a company-approved retention duration and effective date. This schedule is metadata only: it never deletes or purges audit history.</p></div>
              <button className="button secondary" type="button" onClick={()=>loadRetention(false)} disabled={loading||retentionLoading||auditBlocked}>Load retention schedule</button></div>
            {retentionError?<><p className="error-note" role="alert">{retentionError}</p><button className="button secondary" type="button" onClick={restartRetentionImpact} disabled={retentionLoading||!retentionReviewScheduleId}>Restart affected-entry review</button></>:null}
            {retentionLoading&&!retentionImpact?<p className="body-copy" role="status">{retentionRestarting?'Starting a fresh retention-impact review…':'Loading retention-impact review…'}</p>:null}
            {retention?.effectiveSchedule?<div className="body-copy" data-testid="retention-effective"><strong>Currently effective version {retention.effectiveSchedule.scheduleVersion}: {retention.effectiveSchedule.retentionDays} days from {new Date(retention.effectiveSchedule.effectiveAt).toLocaleString()} · Policy {retention.effectiveSchedule.policyReference}</strong>
              <p>{retention.impactPreview.effectiveSchedule.beyondDurationCount} audit entries would be beyond this duration at the estimate date; {retention.impactPreview.effectiveSchedule.heldConflictCount} have active legal holds. Review only—no history is deleted.</p>
              <button className="button secondary" type="button" onClick={()=>loadRetentionImpact(retention.effectiveSchedule.scheduleId)} disabled={retentionLoading}>Review affected audit entries</button>
            </div>:null}
            {retention?.approvedSchedule&&retention.approvedSchedule.scheduleId!==retention.effectiveSchedule?.scheduleId?<div className="body-copy" data-testid="retention-approved">Approved upcoming version {retention.approvedSchedule.scheduleVersion}: {retention.approvedSchedule.retentionDays} days from {new Date(retention.approvedSchedule.effectiveAt).toLocaleString()} · Policy {retention.approvedSchedule.policyReference}
              <p>{retention.impactPreview.approvedSchedule.beyondDurationCount} audit entries would be beyond this duration by then; {retention.impactPreview.approvedSchedule.heldConflictCount} have active legal holds. Review only—no history is deleted.</p>
              <button className="button secondary" type="button" onClick={()=>loadRetentionImpact(retention.approvedSchedule.scheduleId)} disabled={retentionLoading}>Review affected audit entries</button>
            </div>:null}
            {retention?.pendingSchedule?<div className="body-copy" data-testid="retention-pending"><strong>Version {retention.pendingSchedule.scheduleVersion} awaiting independent review</strong>
              <p>{retention.pendingSchedule.retentionDays} days · Effective {new Date(retention.pendingSchedule.effectiveAt).toLocaleString()} · Policy {retention.pendingSchedule.policyReference}</p>
              <p>{retention.impactPreview.pendingSchedule.beyondDurationCount} audit entries would be beyond this duration at the estimate date; {retention.impactPreview.pendingSchedule.heldConflictCount} have active legal holds.</p>
              <p>Proposed by {retention.pendingSchedule.actorId.slice(0,8)} · {retention.pendingSchedule.reason}</p>
              <button className="button secondary" type="button" onClick={()=>loadRetentionImpact(retention.pendingSchedule.scheduleId)} disabled={retentionLoading}>Review affected audit entries</button>
              {canReviewHold&&session?.subject?.toLowerCase()!==retention.pendingSchedule.actorId.toLowerCase()?<>
                <button className="button secondary" type="button" onClick={()=>startRetention('approve',retention.pendingSchedule)}>Approve version</button>{' '}
                <button className="button secondary" type="button" onClick={()=>startRetention('reject',retention.pendingSchedule)}>Reject version</button>
              </>:null}
            </div>:null}
            {canRequestHold&&!retention?.pendingSchedule?<button className="button secondary" type="button" onClick={()=>startRetention('propose')} disabled={retentionLoading}>Propose schedule</button>:null}
            {retention?.events?.length?<ul className="tenant-entitlements-list">{retention.events.map(item=><li key={item.eventId}>
              <span><strong>Version {item.scheduleVersion} · {item.action.replaceAll('schedule_','')}</strong><small>{item.retentionDays} days · Effective {new Date(item.effectiveAt).toLocaleString()} · Policy {item.policyReference}</small><small>{item.reason}</small></span>
              <small>Recorded {new Date(item.occurredAt).toLocaleString()}</small>
            </li>)}</ul>:null}
            {retentionCursor?<button className="button secondary" type="button" onClick={()=>loadRetention(true)} disabled={retentionLoading}>Load more schedule history</button>:null}
            {retention&&!retention.events.length&&!retentionError?<p className="body-copy">No schedule has been approved. Propose the company’s written policy to begin a versioned record.</p>:null}
            {retentionImpact?<div data-testid="retention-impact" className="tenant-export-history">
              <h4>Affected audit entries</h4><p>{retentionImpact.totalCount} entries would be beyond the stated {retentionImpact.schedule.retentionDays}-day duration; {retentionImpact.heldConflictCount} have an active legal hold. This report does not expire or remove entries.</p>
              {retentionImpact.totalCount===0?<p className="body-copy" role="status">No audit entries match this retention schedule and report date.</p>:null}
              {retentionImpact.totalCount>0&&retentionImpact.heldConflictCount===0?<p className="body-copy" role="status">None of the affected audit entries have an active legal hold.</p>:null}
              <p className="body-copy">Schedule version {retentionImpact.schedule.scheduleVersion} · Policy {retentionImpact.schedule.policyReference}</p>
              <p className="body-copy">Policy effective {new Date(retentionImpact.schedule.effectiveAt).toLocaleString()}</p>
              <p className="body-copy">Report as of {new Date(retentionImpact.asOf).toLocaleString()}</p>
              <p className="body-copy" role="status" aria-live="polite">Showing {retentionImpact.items.length} of {retentionImpact.totalCount} affected entries.</p>
              <p className="body-copy" role="status" aria-live="polite" aria-label="Loaded active holds; counts affected entries under active hold, not legal-hold requests.">Affected entries under active hold: {loadedRetentionHoldCount} of {retentionImpact.heldConflictCount} total.</p>
              <button className="button secondary" type="button" onClick={()=>downloadRetentionImpactCsv(retentionImpact)} disabled={retentionImpact.items.length!==retentionImpact.totalCount} aria-description="Filename includes the exact time this retention review CSV was generated. Formula-like values following Unicode whitespace or invisible format characters are neutralized.">Download retention review CSV</button>
              <div className="tenant-export-history" data-testid="retention-csv-verifier">
                <h4>Verify a downloaded retention CSV</h4>
                <p className="body-copy">Check the file against its embedded SHA-256 checksum. The selected file stays in this browser and is never uploaded.</p>
                <p className="body-copy" id="retention-csv-size-guidance">{RETENTION_CSV_SIZE_GUIDANCE}</p><p className="body-copy">The file picker resets after selection, so you can retry the same CSV after any result.</p>
                <p className="body-copy">This checksum detects changes to the file; it does not authenticate who created the CSV.</p>
                <p className="body-copy">Duplicate export IDs and mismatched row totals fail verification.</p>
                <p className="body-copy">Exactly one supported schema version is required.</p>
                <p className="body-copy">Branch totals are reconciled to the included detail rows.</p>
                <p className="body-copy">Detail and summary branch IDs are checked against the declared authorized scope.</p>
                <p className="body-copy">Record-kind summaries must reconcile to each detail row.</p>
                <p className="body-copy">Detail rows use captured-time order, with export ID as the tie-breaker.</p>
                <p className="body-copy">The active-hold total must match the held detail rows.</p>
                <p className="body-copy">Verification requires a review-only, audit-metadata-only export.</p>
                <p className="body-copy">Formula-leading cells must already be neutralized for spreadsheets.</p>
                <p className="body-copy">Blank fields do not mean zero or false.</p>
                <p className="body-copy">CSV definitions must match the supported verifier contract.</p>
                <input type="file" accept=".csv,text/csv" aria-label="Choose a retention CSV to verify" aria-describedby="retention-csv-size-guidance" disabled={retentionCsvVerification?.status==='checking'} onChange={event=>{const file=event.currentTarget.files?.[0];event.currentTarget.value='';if(file)verifyRetentionCsv(file);}} />
                {retentionCsvVerification?<p className={retentionCsvVerification.status==='error'?'error-note':'body-copy'} role={retentionCsvVerification.status==='error'?'alert':'status'} aria-live="polite">{retentionCsvVerification.message}</p>:null}{['checking','error'].includes(retentionCsvVerification?.status)&&retentionCsvVerification.filename?<p className="body-copy" role={retentionCsvVerification.status==='checking'?'status':undefined} aria-live="polite">Selected file: <strong>{retentionCsvVerification.filename}</strong>; file size: {retentionCsvVerification.fileSizeBytes.toLocaleString()} bytes.</p>:null}{retentionCsvVerification?.detail?<p className="body-copy" aria-live="polite">Validation detail: {retentionCsvVerification.detail}</p>:null}
                {retentionCsvVerification?.status==='verified'?<><p className="body-copy">Verified file: <strong>{retentionCsvVerification.filename}</strong></p><p className="body-copy" role="status">File size: {retentionCsvVerification.fileSizeBytes.toLocaleString()} bytes.</p><p className="body-copy">SHA-256 <code>{retentionCsvVerification.checksum}</code></p><p className="body-copy" role="status">{retentionCsvVerification.detailsCount} audit row{retentionCsvVerification.detailsCount===1?'':'s'} covered by this checksum.</p><p className="body-copy" role="status">{retentionCsvVerification.heldDetailCount} active-hold audit row{retentionCsvVerification.heldDetailCount===1?'':'s'} verified.</p><p className="body-copy" role="status">{retentionCsvVerification.metadataTimestampCount} UTC metadata timestamps validated.</p><p className="body-copy" role="status">Authorized branch summaries match the detail rows.</p><p className="body-copy" role="status">All included branch IDs match the declared authorized scope.</p><p className="body-copy" role="status">Record-kind summaries match the detail rows.</p><p className="body-copy" role="status">Detail rows match the declared order.</p><p className="body-copy" role="status">Review-only purpose and metadata-only scope verified.</p><p className="body-copy" role="status">No unsafe spreadsheet formulas found.</p><p className="body-copy" role="status">Blank values remain distinct from zero and false.</p><p className="body-copy" role="status">CSV parser dictionaries match the verifier contract.</p><p className="body-copy" role="status">Detail columns match their documented meanings and order.</p><p className="body-copy" role="status">All CSV dictionary entries are complete and unique.</p><p className="body-copy" role="status">Detail column types match the supported CSV schema.</p><p className="body-copy" role="status">Metadata field types match the supported CSV schema.</p><p className="body-copy" role="status">Schedule version and retention duration are valid positive integers.</p><p className="body-copy" role="status">Affected-entry totals are valid nonnegative safe integers.</p><p className="body-copy" role="status">Report metadata field names are unique; blank values remain allowed.</p><p className="body-copy" role="status">Required report metadata follows the supported order.</p><p className="body-copy" role="status">All CSV fields use the canonical quoted format.</p><p className="body-copy" role="status">CSV text is valid UTF-8.</p><p className="body-copy" role="status">One documented checksum definition and one final checksum trailer are present.</p></>:null}
              </div>
              {retentionImpact.items.length!==retentionImpact.totalCount?<p className="body-copy">Load all report pages before downloading the complete review.</p>:null}
              <p className="body-copy">Snapshot captured {new Date(retentionImpact.snapshotAt).toLocaleString()}</p>
              <p className="body-copy">Review scope covers all {retentionImpact.scope.branchIds.length} authorized {retentionImpact.scope.branchIds.length===1?'branch':'branches'} in this legal entity.</p>
              {retentionImpact.items.length?<ul className="tenant-entitlements-list">{retentionImpact.items.map(item=><li key={item.exportId}>
                <span><strong>{item.kind} export · {item.exportId.slice(0,8)}</strong><small>Captured {new Date(item.capturedAt).toLocaleString()} · {item.branchIds.length} branch(es)</small></span>
                <span className="tenant-entitlement-status">{item.legalHoldActive?'Active legal hold':'No active legal hold'}</span>
              </li>)}</ul>:null}
              {retentionImpact.nextCursor?<button className="button secondary" type="button" onClick={()=>loadRetentionImpact(retentionImpact.schedule.scheduleId,retentionImpact.nextCursor,true)} disabled={retentionLoading}>Load more affected entries</button>:null}
            </div>:null}
            {retentionDraft?<form className="tenant-hold-form" onSubmit={submitRetention}>
              {retentionDraft.action==='propose'?<>
                <label htmlFor="tenant-retention-days">Retention duration in days</label>
                <input id="tenant-retention-days" type="number" min="1" max="36500" step="1" required value={retentionDraft.retentionDays} onChange={event=>setRetentionDraft(current=>({...current,retentionDays:event.target.value}))}/>
                <label htmlFor="tenant-retention-effective">Effective date and time</label>
                <input id="tenant-retention-effective" type="datetime-local" required value={retentionDraft.effectiveAt} onChange={event=>setRetentionDraft(current=>({...current,effectiveAt:event.target.value}))}/>
                <label htmlFor="tenant-retention-policy">Company policy reference</label>
                <input id="tenant-retention-policy" maxLength={200} required value={retentionDraft.policyReference} onChange={event=>setRetentionDraft(current=>({...current,policyReference:event.target.value}))}/>
              </>:null}
              <label htmlFor="tenant-retention-reason">Reason for {retentionDraft.action}</label>
              <textarea id="tenant-retention-reason" minLength={10} maxLength={1000} required value={retentionDraft.reason} onChange={event=>setRetentionDraft(current=>({...current,reason:event.target.value}))}/>
              <div><button className="button primary" type="submit" disabled={retentionLoading||retentionDraft.reason.trim().length<10}>{retentionLoading?'Saving…':'Record schedule decision'}</button>{' '}
                <button className="button secondary" type="button" onClick={()=>setRetentionDraft(null)} disabled={retentionLoading}>Cancel</button></div>
            </form>:null}
          </div>
        </div>:null}
      </div>
      <p className="body-copy">Your assigned permissions and branch scope remain the access controls for current workflows.</p>
      <p className="body-copy">Changes require signed control requests and approval by a different enrolled operator.</p>
      <ul className="tenant-entitlements-list tenant-entitlements-routes">{(data.routeFeatures??[]).map(feature=><li key={feature.code}>
        <span><strong>{data.features.find(item=>item.code===feature.code)?.name??feature.code}</strong><small>Access checks cover: {feature.workflows.join('; ')}.</small></span>
        <span className="tenant-entitlement-status">Mapped</span>
      </li>)}</ul>
      <ul className="tenant-entitlements-list">{data.features.map(feature=><li key={feature.code}>
        <span><strong>{feature.name}</strong><small>{feature.description}</small></span>
        <span className={`tenant-entitlement-status ${feature.state}`} data-feature={feature.code}>{label[feature.state]??'Unavailable'}</span>
      </li>)}</ul>
    </>}
  </section>;
}
