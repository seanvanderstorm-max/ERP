import {localCalendarDay} from './workspace-overview.mjs';
import {validRowLocation} from './claim-roof-location.mjs';
import {validLineSide} from './variance-worksheet.mjs';

const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>0;
const states=['prepared','approved','returned'];
export const validWorksheetPin=w=>Boolean(w&&typeof w.id==='string'&&revision(w.revision)&&hash(w.sha256)&&states.includes(w.status));
const validChoice=c=>Boolean(c&&validRowLocation(c.line)&&c.key===c.line.code&&(c.line.carrier||c.line.contractor)&&
  validLineSide(c.line.carrier,c.line)&&validLineSide(c.line.contractor,c.line));
export function validDueDate(v){
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v<'0001-01-01')return false;
  const time=Date.parse(v+'T00:00:00Z');return Number.isFinite(time)&&new Date(time).toISOString().slice(0,10)===v;
}
const textWithin=(v,max)=>typeof v==='string'&&Boolean(v.trim())&&v===v.trim()&&v.length<=max&&!/\p{Cc}/u.test(v);
function validResolution(r,askedRevision){
  return r&&typeof r.id==='string'&&revision(r.revision)&&r.revision>askedRevision&&hash(r.sha256)&&
    validDueDate(r.evidenceDate)&&textWithin(r.evidenceReference,200)&&textWithin(r.answer,1000)&&
    typeof r.resolvedBy==='string'&&Boolean(r.resolvedBy)&&Number.isFinite(Date.parse(r.resolvedAt));
}
export function validQuestion(q){
  return Boolean(q&&typeof q.id==='string'&&revision(q.revision)&&hash(q.sha256)&&validWorksheetPin(q.worksheet)&&validChoice(q.line)&&
    typeof q.ownerName==='string'&&q.ownerName.trim()&&typeof q.question==='string'&&q.question.trim()&&validDueDate(q.dueDate)&&
    typeof q.askedAt==='string'&&typeof q.askedBy==='string'&&
    (q.status==='open'&&q.resolution===null||q.status==='resolved'&&validResolution(q.resolution,q.revision)));
}
export function validQuestionPage(p,before){
  if(!p||!Number.isSafeInteger(p.revision)||p.revision<0||(p.revision===0?p.sha256!==null:!hash(p.sha256))||
    (p.worksheet!==null&&!validWorksheetPin(p.worksheet))||typeof p.superseded!=='boolean'||
    !Array.isArray(p.lineCandidates)||!p.lineCandidates.every(validChoice)||new Set(p.lineCandidates.map(c=>c.key)).size!==p.lineCandidates.length||
    !Number.isSafeInteger(p.openCount)||p.openCount<0||!Array.isArray(p.items)||!p.items.every(validQuestion))return false;
  let prior=before??Infinity;
  for(const item of p.items){
    if(item.revision>=prior||item.revision>p.revision||item.resolution?.revision>p.revision)return false;
    prior=item.revision;
  }
  return p.nextBeforeRevision===null||(p.items.length>0&&p.nextBeforeRevision===prior);
}
export function questionFacts(report,draft){
  if(report.superseded||!report.worksheet||!report.lineCandidates.some(c=>c.key===draft.lineKey))
    throw Error('Choose a variance line from the current worksheet.');
  const ownerName=draft.ownerName.trim(),question=draft.question.trim();
  if(!ownerName||ownerName.length>160||/\p{Cc}/u.test(ownerName))throw Error('Enter the named person or desk responsible for the question.');
  if(!question||question.length>1000||/\p{Cc}/u.test(question))throw Error('Enter a single-line worksheet question of up to 1,000 characters.');
  if(!validDueDate(draft.dueDate))throw Error('Enter a valid question due date.');
  return {action:'ask',worksheetRevision:report.worksheet.revision,worksheetSha256:report.worksheet.sha256,lineKey:draft.lineKey,ownerName,dueDate:draft.dueDate,question};
}
export function resolutionFacts(report,draft,today=localCalendarDay()){
  const question=report.items.find(q=>q.id===draft.questionId&&q.sha256===draft.questionSha256&&q.status==='open');
  if(!question)throw Error('Refresh and choose an open worksheet question.');
  if(!validDueDate(draft.evidenceDate)||draft.evidenceDate>today)throw Error('Choose a valid evidence date on or before today.');
  const evidenceReference=draft.evidenceReference.trim(),answer=draft.answer.trim();
  if(!textWithin(evidenceReference,200))throw Error('Enter a single-line evidence reference of up to 200 characters.');
  if(!textWithin(answer,1000))throw Error('Enter a single-line clarification answer of up to 1,000 characters.');
  return {action:'resolve',questionId:question.id,evidenceDate:draft.evidenceDate,evidenceReference,answer};
}
