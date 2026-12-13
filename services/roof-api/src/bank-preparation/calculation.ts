import {createHash} from 'node:crypto';
import {exact,estimateText as text} from '../estimates/calculation.js';
import {uuid} from '../production/calculation.js';
import {fail} from '../purchasing/issuance-contract.js';
import type {V} from '../material-receipts/calculation.js';

export const bankFormat='roofus-bank-csv-v1';
export const kinds=['policy','import','reconciliation'];
export const MAX_BANK_CSV_BYTES=1024*1024;
const bad=(message:string):never=>fail('INVALID_BANK_PREPARATION',400,message);
const noControls=(value:string)=>!/[\x00-\x1f\x7f-\x9f]/.test(value);
export function bankCents(value:unknown,nonzero=false):string{
 if(typeof value!=='string'||!/^\-?(?:0|[1-9]\d{0,17})$/.test(value)||value==='-0'||nonzero&&BigInt(value)===0n)bad('Use canonical signed whole-cent strings with at most 18 digits');
 return value as string;
}
export function bankDay(value:unknown):string{
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)bad('Valid ISO date required');
 return value as string;
}
function ref(p:V){exact(p,['jobId','documentId','versionId']);return {jobId:uuid(p.jobId),documentId:uuid(p.documentId),versionId:uuid(p.versionId)};}
function boundedText(value:unknown,max:number,required=true){const out=text(value,max,required);if(!noControls(out))bad('Control characters are not permitted');return out;}
function list(value:any,max:number):V[]{if(!Array.isArray(value)||value.length>max)bad('Bounded list required');return value;}
export function normalizeBankPreparation(kind:string,d:V):V{
 const fields:V={policy:['profileId','profileVersionId','chartId','chartVersionId','accountLabel','bankAccountCode','format','matchWindowDays'],import:['policyId','policyVersionId','startsOn','endsOn','openingCents','closingCents','statementReference','sourceDocument'],reconciliation:['importId','importVersionId','bookOpeningCents','matches','acknowledgeExceptions']};
 if(!kinds.includes(kind))bad('Supported bank preparation kind required');
 exact(d,['title','documents','notes',...fields[kind]]);
 const documents=list(d.documents,30).map(ref);
 if(!documents.length||new Set(documents.map(p=>p.versionId)).size!==documents.length)bad('One to 30 distinct private document references required');
 const base={title:text(d.title,200,true),documents,notes:text(d.notes,4000)};
 if(kind==='policy'){
  if(d.format!==bankFormat||!Number.isSafeInteger(d.matchWindowDays)||d.matchWindowDays<0||d.matchWindowDays>10)bad('Declare roofus-bank-csv-v1 and a 0 to 10 day matching window');
  return {...base,...Object.fromEntries(['profileId','profileVersionId','chartId','chartVersionId'].map(k=>[k,uuid(d[k])])),accountLabel:boundedText(d.accountLabel,200),bankAccountCode:boundedText(d.bankAccountCode,100),format:bankFormat,matchWindowDays:d.matchWindowDays};
 }
 if(kind==='import'){
  const startsOn=bankDay(d.startsOn),endsOn=bankDay(d.endsOn),sourceDocument=ref(d.sourceDocument);
  if(startsOn>endsOn||endsOn>new Date().toISOString().slice(0,10))bad('Statement range must be ordered and nonfuture');
  if(!documents.some(p=>p.jobId===sourceDocument.jobId&&p.documentId===sourceDocument.documentId&&p.versionId===sourceDocument.versionId))bad('The exact source CSV must be included in private evidence');
  return {...base,policyId:uuid(d.policyId),policyVersionId:uuid(d.policyVersionId),startsOn,endsOn,openingCents:bankCents(d.openingCents),closingCents:bankCents(d.closingCents),statementReference:boundedText(d.statementReference,200),sourceDocument};
 }
 if(typeof d.acknowledgeExceptions!=='boolean')bad('Explicit exception acknowledgment required');
 const matches=list(d.matches,1000).map(m=>{exact(m,['lineId','ledger','journalId']);if(!['cash','payment','adjustment'].includes(m.ledger))bad('Supported cash, payment or adjustment ledger required');return {lineId:boundedText(m.lineId,200),ledger:m.ledger,journalId:uuid(m.journalId)};});
 if(new Set(matches.map(m=>m.lineId)).size!==matches.length||new Set(matches.map(m=>m.ledger+':'+m.journalId)).size!==matches.length)bad('Each bank line and book journal may be matched only once');
 return {...base,importId:uuid(d.importId),importVersionId:uuid(d.importVersionId),bookOpeningCents:bankCents(d.bookOpeningCents),matches,acknowledgeExceptions:d.acknowledgeExceptions};
}

/** Parse the exact retained bytes. No numeric conversion or permissive replacement decoding is used. */
export function parseBankCSV(bytes:Buffer,startsOn:string,endsOn:string){
 bankDay(startsOn);bankDay(endsOn);
 if(startsOn>endsOn||endsOn>new Date().toISOString().slice(0,10))bad('Statement range must be ordered and nonfuture');
 if(!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>MAX_BANK_CSV_BYTES)bad('Bank CSV must contain 1 byte to 1 MiB');
 let source:string;
 try{source=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{bad('Bank CSV must be valid UTF-8');}
 const rows:string[][]=[],row:string[]=[];let cell='',state:'start'|'plain'|'quoted'|'closed'='start';
 const addCell=()=>{if(cell.length>1000)bad('Bank CSV cell exceeds 1000 characters');row.push(cell);cell='';state='start';if(row.length>4)bad('Bank CSV requires exactly four columns');};
 const addRow=()=>{addCell();if(row.length!==4)bad('Bank CSV requires exactly four columns');rows.push([...row]);row.length=0;if(rows.length>1001)bad('Bank CSV supports at most 1000 activity rows');};
 for(let i=0;i<source!.length;i++){
  const ch=source![i]!;
  if(ch==='\r'||ch==='\n'){
   if(state==='quoted')bad('Line breaks inside bank CSV cells are not supported');
   if(ch==='\r'){if(source![i+1]!=='\n')bad('Use LF or CRLF record separators');i++;}
   addRow();continue;
  }
  if(!noControls(ch))bad('Bank CSV contains a disallowed control character');
  if(state==='quoted'){
   if(ch==='"'){if(source![i+1]==='"'){cell+='"';i++;}else state='closed';}
   else cell+=ch;
  }else if(state==='closed'){
   if(ch!==',')bad('Only a delimiter may follow a closing quote');addCell();
  }else if(ch===',')addCell();
  else if(ch==='"'){if(state!=='start')bad('Quotes must begin at the start of a CSV field');state='quoted';}
  else{cell+=ch;state='plain';}
  if(cell.length>1000)bad('Bank CSV cell exceeds 1000 characters');
 }
 if(state==='quoted')bad('Bank CSV has an unterminated quoted field');
 if(cell.length||row.length||state!=='start')addRow();
 if(rows.length<2||rows[0]!.join(',')!=='external_id,posted_date,description,amount_cents')bad('Use the exact bank CSV header and at least one activity row');
 const ids=new Set<string>(),similar=new Set<string>();let duplicateLikeCount=0,movement=0n;
 const lines=rows.slice(1).map(r=>{
  const [externalId,postedDate,description,amount]=r as [string,string,string,string];
  if(!externalId||externalId.length>200||externalId.trim()!==externalId||!noControls(externalId)||ids.has(externalId))bad('Bank external IDs must be nonempty, unpadded, distinct and at most 200 characters');
  ids.add(externalId);bankDay(postedDate);
  if(postedDate<startsOn||postedDate>endsOn)bad('Bank row date is outside its statement range');
  if(!description.trim()||description.length>1000)bad('Bank description must contain 1 to 1000 characters');
  const amountCents=bankCents(amount,true),similarKey=JSON.stringify([postedDate,description,amountCents]);
  if(similar.has(similarKey))duplicateLikeCount++;similar.add(similarKey);movement+=BigInt(amountCents);
  return {lineId:createHash('sha256').update('roofus-bank-line-v1\0'+externalId).digest('hex'),externalId,postedDate,description,amountCents};
 });
 return {format:bankFormat,sourceSha256:createHash('sha256').update(bytes).digest('hex'),byteLength:bytes.length,lines,movementCents:movement.toString(),duplicateLikeCount};
}

/** Comparison only: a matching imported line never becomes a second accounting transaction. */
export function bankComparison(importPacket:V,bookRows:V[],matches:V[],bookOpeningCents:string,matchWindowDays:number){
 const {startsOn,endsOn}=importPacket;bankDay(startsOn);bankDay(endsOn);bankCents(importPacket.openingCents);bankCents(importPacket.closingCents);bankCents(bookOpeningCents);
 if(startsOn>endsOn||!Number.isSafeInteger(matchWindowDays)||matchWindowDays<0||matchWindowDays>10)bad('Valid range and bounded matching window required');
 const lines=importPacket.lines as V[];
 if(!Array.isArray(lines)||lines.length>1000||!Array.isArray(bookRows)||!Array.isArray(matches)||matches.length>1000)bad('Bounded bank comparison inputs required');
 const key=(r:V)=>r.ledger+':'+r.journalId,byJournal=new Map<string,V>(),byLine=new Map<string,V>();
 for(const l of lines){bankDay(l.postedDate);bankCents(l.amountCents,true);if(typeof l.lineId!=='string'||byLine.has(l.lineId)||l.postedDate<startsOn||l.postedDate>endsOn)bad('Unique bank lines must belong to the statement period');byLine.set(l.lineId,l);}
 for(const r of bookRows){bankDay(r.accountingDate);bankCents(r.amountCents,true);if(!['cash','payment','adjustment'].includes(r.ledger)||typeof r.journalId!=='string'||byJournal.has(key(r)))bad('Unique book journal identities required');byJournal.set(key(r),r);}
 const periodBookRows=bookRows.filter(r=>r.accountingDate>=startsOn&&r.accountingDate<=endsOn),priorBookRows=bookRows.filter(r=>r.accountingDate<startsOn),excludedBookRows=bookRows.filter(r=>r.accountingDate>endsOn);
 const matchable=(l:V,r:V)=>r.eligible===true&&r.reversedAtCutoff!==true&&r.accountingDate>=startsOn&&r.accountingDate<=endsOn&&r.amountCents===l.amountCents&&Math.abs(Date.parse(r.accountingDate+'T00:00:00Z')-Date.parse(l.postedDate+'T00:00:00Z'))<=matchWindowDays*86400000;
 const usedLines=new Set<string>(),usedJournals=new Set<string>();
 const normalizedMatches=matches.map(m=>{exact(m,['lineId','ledger','journalId']);const l=byLine.get(m.lineId),r=byJournal.get(key(m));if(!l||!r||usedLines.has(m.lineId)||usedJournals.has(key(m))||!matchable(l,r))bad('Matches require unique eligible journals, exact signed cents, period and date window');usedLines.add(m.lineId);usedJournals.add(key(m));return {lineId:m.lineId,ledger:m.ledger,journalId:m.journalId};});
 const unmatchedBankLines=lines.filter(l=>!usedLines.has(l.lineId)),unmatchedBookRows=periodBookRows.filter(r=>!usedJournals.has(key(r)));
 const suggestions=unmatchedBankLines.map(l=>({lineId:l.lineId,candidates:unmatchedBookRows.filter(r=>matchable(l,r)).map(r=>({ledger:r.ledger,journalId:r.journalId}))}));
 const bankMovement=lines.reduce((sum,l)=>sum+BigInt(l.amountCents),0n),bankOpening=BigInt(importPacket.openingCents),bankClosing=BigInt(importPacket.closingCents),bookOpening=BigInt(bookOpeningCents),bookMovement=periodBookRows.reduce((sum,r)=>sum+BigInt(r.amountCents),0n),bookClosing=bookOpening+bookMovement,bankControlDifference=bankOpening+bankMovement-bankClosing,difference=bankClosing-bookClosing;
 if(importPacket.movementCents!==bankMovement.toString())bad('Parsed bank movement does not equal its retained rows');
 return {periodBookRows,priorBookRows,excludedBookRows,matches:normalizedMatches,suggestions,unmatchedBankLines,unmatchedBookRows,totals:{bankOpeningCents:bankOpening.toString(),bankMovementCents:bankMovement.toString(),bankClosingCents:bankClosing.toString(),bankControlDifferenceCents:bankControlDifference.toString(),bookOpeningCents:bookOpening.toString(),bookMovementCents:bookMovement.toString(),bookClosingCents:bookClosing.toString(),differenceCents:difference.toString()},exceptionCount:unmatchedBankLines.length+unmatchedBookRows.length+priorBookRows.length+Number(importPacket.duplicateLikeCount??0)+(bankControlDifference!==0n?1:0)+(difference!==0n?1:0)};
}
