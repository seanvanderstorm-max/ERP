import {exact,estimateText as text} from '../estimates/calculation.js';
import {uuid} from '../production/calculation.js';
import {bankDay} from '../bank-preparation/calculation.js';
import {fail} from '../purchasing/issuance-contract.js';
import type {V} from '../material-receipts/calculation.js';

export const kinds=['review'];
export const classifications=['timing','bank_fee','interest','transfer','duplicate_suspected','source_correction','unidentified'];
function bad(message:string):never{return fail('INVALID_BANK_REVIEW',400,message);}
const list=(v:unknown,max=2000):V[]=>Array.isArray(v)&&v.length<=max?v:bad('A bounded list is required');
const byKey=(a:V,b:V)=>a.key.localeCompare(b.key);
const sum=(rows:V[])=>rows.reduce((n,r)=>n+BigInt(r.amountCents),0n);
const cents=(v:unknown,nonzero=false):string=>typeof v==='string'&&/^-?(?:0|[1-9]\d{0,35})$/.test(v)&&v!=='-0'&&(!nonzero||BigInt(v)!==0n)?v:bad('Exact canonical signed whole cents required');
const dayAfter=(day:string)=>new Date(Date.parse(bankDay(day)+'T00:00:00Z')+86400000).toISOString().slice(0,10);

export function bookItemKey(ledger:unknown,journalId:unknown){if(!['cash','payment','adjustment'].includes(ledger as string))bad('Cash, payment or adjustment ledger required');return 'book:'+ledger+':'+uuid(journalId);}
export function bankItemKey(importVersionId:unknown,lineId:unknown){if(typeof lineId!=='string'||!/^[a-f0-9]{64}$/.test(lineId))bad('Canonical bank line hash required');return 'bank:'+uuid(importVersionId)+':'+lineId;}
function itemKey(v:unknown,side?:'bank'|'book'){
 if(typeof v!=='string')bad('Canonical item key required');const parts=(v as string).split(':');
 if(parts.length!==3||side&&parts[0]!==side)bad('Canonical item key has an incompatible side');
 if(parts[0]==='book')return bookItemKey(parts[1],parts[2]);
 if(parts[0]==='bank')return bankItemKey(parts[1],parts[2]);
 return bad('Canonical bank or book item key required');
}
function ref(v:V){exact(v,['jobId','documentId','versionId']);return {jobId:uuid(v.jobId),documentId:uuid(v.documentId),versionId:uuid(v.versionId)};}
function unique(values:string[],message:string){if(new Set(values).size!==values.length)bad(message);}

export function normalizeBankReview(kind:string,d:V):V{
 if(!kinds.includes(kind))bad('Supported bank review kind required');
 exact(d,['title','documents','notes','reconciliationId','reconciliationVersionId','previousReviewId','previousReviewVersionId','openingBookItems','openingDeclaration','matches','reversalPairs','dispositions','acknowledgeExceptions']);
 const documents=list(d.documents,30).map(ref);if(!documents.length)bad('Current private evidence is required');unique(documents.map(p=>p.versionId),'Duplicate private evidence');
 const initial=d.previousReviewId===null&&d.previousReviewVersionId===null;
 const previousReviewId=initial?null:uuid(d.previousReviewId),previousReviewVersionId=initial?null:uuid(d.previousReviewVersionId);
 const openingBookItems=list(d.openingBookItems).map(r=>{exact(r,['ledger','journalId']);const key=bookItemKey(r.ledger,r.journalId);return {ledger:key.split(':')[1]!,journalId:uuid(r.journalId)};});unique(openingBookItems.map(r=>bookItemKey(r.ledger,r.journalId)),'Opening book identities must be distinct');
 const openingDeclaration=text(d.openingDeclaration,4000,initial);
 if(!initial&&(openingBookItems.length||openingDeclaration))bad('Continuation openings come only from the exact accepted predecessor');
 const matches=list(d.matches).map(m=>{exact(m,['bankKey','bookKey']);return {bankKey:itemKey(m.bankKey,'bank'),bookKey:itemKey(m.bookKey,'book')};});unique(matches.map(m=>m.bankKey),'A bank item can be matched once');unique(matches.map(m=>m.bookKey),'A book item can be matched once');
 const reversalPairs=list(d.reversalPairs).map(r=>{exact(r,['bookKey','reversalKey','reason']);return {bookKey:itemKey(r.bookKey,'book'),reversalKey:itemKey(r.reversalKey,'book'),reason:text(r.reason,4000,true)};});unique([...matches.map(m=>m.bookKey),...reversalPairs.flatMap(r=>[r.bookKey,r.reversalKey])],'A book item can be consumed only once');
 const dispositions=list(d.dispositions).map(r=>{exact(r,['itemKey','classification','reason','followUpOn']);if(!classifications.includes(r.classification))bad('Supported follow-up classification required');return {itemKey:itemKey(r.itemKey),classification:r.classification,reason:text(r.reason,4000,true),followUpOn:bankDay(r.followUpOn)};});unique(dispositions.map(r=>r.itemKey),'Each closing item has one disposition');
 if(typeof d.acknowledgeExceptions!=='boolean')bad('Explicit exception acknowledgment required');
 return {title:text(d.title,200,true),documents,notes:text(d.notes,4000),reconciliationId:uuid(d.reconciliationId),reconciliationVersionId:uuid(d.reconciliationVersionId),previousReviewId,previousReviewVersionId,openingBookItems,openingDeclaration,matches,reversalPairs,dispositions,acknowledgeExceptions:d.acknowledgeExceptions};
}

const eligible=(r:V)=>r.eligible===true&&r.reversedAtCutoff!==true&&r.kind!=='reversal'&&r.sourceStatus==='current';
const financialFields=['ledger','journalId','sha256','kind','targetJournalId','sourceId','sourceVersionId','accountingDate','amountCents','reference'];
function sameFinancial(a:V,b:V){return financialFields.every(k=>(a[k]??null)===(b[k]??null));}
function bookItem(r:V,carried:boolean):V{return {...r,key:bookItemKey(r.ledger,r.journalId),side:'book',date:bankDay(r.accountingDate),amountCents:cents(r.amountCents,true),carried};}
function bankItem(r:V,versionId:string,carried:boolean):V{return {...r,key:bankItemKey(versionId,r.lineId),side:'bank',date:bankDay(r.postedDate),amountCents:cents(r.amountCents,true),importVersionId:versionId,carried};}

/** Review only. Matches and reversals consume comparison items, never financial journals. */
export function bankReviewCalculation(sourcePacket:V,previousCalculation:V|null,bookRows:V[],data:V):V{
 const d=normalizeBankReview('review',data),imported=sourcePacket.import?.snapshot,ip=imported?.packet,comparison=sourcePacket.comparison;
 if(!ip||!comparison)bad('Exact accepted bank reconciliation and import required');
 const startsOn=bankDay(ip.startsOn??imported.data?.startsOn),endsOn=bankDay(ip.endsOn??imported.data?.endsOn),versionId=uuid(sourcePacket.import.versionId);
 if(startsOn>endsOn)bad('Statement period must be ordered');
 const bt=comparison.totals;if(!bt)bad('Declared bank and book totals required');
 const bankOpening=cents(bt.bankOpeningCents),bookOpening=cents(bt.bookOpeningCents),bankClosing=cents(bt.bankClosingCents),bookClosing=cents(bt.bookClosingCents);
 if(bankOpening!==cents(ip.openingCents)||bankClosing!==cents(ip.closingCents))bad('Source statement declarations differ from comparison');
 if(Boolean(previousCalculation)!==(d.previousReviewId!==null))bad('Exact predecessor calculation and references must agree');
 if(previousCalculation){
  if(dayAfter(previousCalculation.endsOn)!==startsOn)bad('Review periods must be contiguous without gaps or overlaps');
  if(bankOpening!==previousCalculation.totals?.bankClosingCents||bookOpening!==previousCalculation.totals?.bookClosingCents)bad('Both current opening declarations must equal prior closing declarations');
 }
 const byBook=new Map<string,V>();
 for(const r of list(bookRows,20000)){
  const key=bookItemKey(r.ledger,r.journalId);bankDay(r.accountingDate);cents(r.amountCents,true);
  if(byBook.has(key)||!['entry','replacement','reversal'].includes(r.kind)||typeof r.eligible!=='boolean'||typeof r.sourceStatus!=='string')bad('Unique verified book journals with explicit eligibility required');
  byBook.set(key,r);
 }
 const sourceMatches=list(comparison.matches),sourceMatchedBooks=new Set(sourceMatches.map(m=>bookItemKey(m.ledger,m.journalId))),sourceMatchedBanks=new Set(sourceMatches.map(m=>bankItemKey(versionId,m.lineId)));
 const currentBankItems=list(comparison.unmatchedBankLines).map(r=>bankItem(r,versionId,false));
 for(const r of currentBankItems)if(r.date<startsOn||r.date>endsOn||sourceMatchedBanks.has(r.key))bad('Unmatched bank items must belong to this source period and remain unconsumed');
 const currentBookItems=list(comparison.unmatchedBookRows).map(pinned=>{
  const key=bookItemKey(pinned.ledger,pinned.journalId),fresh=byBook.get(key);
  if(!fresh||!sameFinancial(pinned,fresh)||fresh.accountingDate<startsOn||fresh.accountingDate>endsOn||sourceMatchedBooks.has(key))bad('Current unmatched book identity/amount changed or falls outside this period');
  return bookItem(fresh,false);
 });
 const openingItems:V[]=[];
 if(previousCalculation){
  for(const old of list(previousCalculation.closingOutstanding,4000)){
   const key=itemKey(old.key);
   if(old.side==='bank'){
    if(key!==bankItemKey(old.importVersionId,old.lineId)||bankDay(old.date??old.postedDate)>previousCalculation.endsOn||old.date!==old.postedDate)bad('Carried bank provenance is inconsistent');
    openingItems.push(bankItem(old,old.importVersionId,true));
   }else if(old.side==='book'){
    const fresh=byBook.get(key);
    if(key!==bookItemKey(old.ledger,old.journalId)||!fresh||!sameFinancial(old,fresh)||fresh.accountingDate>=startsOn)bad('Carried book journal is missing, changed or outside its prior period');
    openingItems.push(bookItem(fresh,true));
   }else bad('Carried item side is invalid');
  }
 }else{
  for(const ref of d.openingBookItems){const key=bookItemKey(ref.ledger,ref.journalId),row=byBook.get(key);if(!row||row.accountingDate>=startsOn||!eligible(row)||sourceMatchedBooks.has(key))bad('An initial opening item must explicitly select an eligible prior-period bank journal');openingItems.push(bookItem(row,true));}
 }
 const bankItems=[...openingItems.filter(r=>r.side==='bank'),...currentBankItems].sort(byKey),bookItems=[...openingItems.filter(r=>r.side==='book'),...currentBookItems].sort(byKey);
 if(bankItems.length+bookItems.length>4000)bad('Review pool exceeds 4000 items; retain the source and prepare a smaller controlled scope');
 unique([...bankItems,...bookItems].map(r=>r.key),'Comparison identities must be unique across opening and current items');
 const byBank=new Map(bankItems.map(r=>[r.key,r])),poolBooks=new Map(bookItems.map(r=>[r.key,r])),usedBank=new Set<string>(),usedBook=new Set<string>();
 const window=sourcePacket.matchWindowDays;if(!Number.isSafeInteger(window)||window<0||window>10)bad('Reviewed match window required');
 for(const m of d.matches){
  const bank=byBank.get(m.bankKey),book=poolBooks.get(m.bookKey);
  if(!bank||!book||usedBank.has(bank.key)||usedBook.has(book.key)||bank.amountCents!==book.amountCents||!eligible(book))bad('Matches require unique available bank/book items with exact signed cents and current eligible sources');
  if(!bank.carried&&!book.carried&&Math.abs(Date.parse(bank.date+'T00:00:00Z')-Date.parse(book.date+'T00:00:00Z'))>window*86400000)bad('Current-period matches must obey the reviewed date window');
  usedBank.add(bank.key);usedBook.add(book.key);
 }
 const currentBookKeys=new Set(currentBookItems.map(r=>r.key));
 for(const pair of d.reversalPairs){
  const original=poolBooks.get(pair.bookKey),reversal=poolBooks.get(pair.reversalKey);
  if(!original||!reversal||usedBook.has(original.key)||usedBook.has(reversal.key)||original.kind==='reversal'||original.reversedAtCutoff!==true||reversal.kind!=='reversal'||reversal.ledger!==original.ledger||reversal.targetJournalId!==original.journalId||BigInt(original.amountCents)+BigInt(reversal.amountCents)!==0n||!currentBookKeys.has(reversal.key)||reversal.date<original.date||reversal.date>endsOn)bad('Reversal pairs require an exact opposite-signed same-ledger target reversal in the current unmatched book pool');
  usedBook.add(original.key);usedBook.add(reversal.key);
 }
 const closingOutstanding=[...bankItems.filter(r=>!usedBank.has(r.key)),...bookItems.filter(r=>!usedBook.has(r.key))].sort(byKey),closingByKey=new Map(closingOutstanding.map(r=>[r.key,r]));
 const dispositions=[...d.dispositions].sort((a,b)=>a.itemKey.localeCompare(b.itemKey));
 for(const r of dispositions)if(!closingByKey.has(r.itemKey)||r.followUpOn<endsOn)bad('Disposition must name an unconsumed closing item and follow up on/after the statement end');
 const classified=new Set(dispositions.map(r=>r.itemKey)),unclassifiedKeys=closingOutstanding.filter(r=>!classified.has(r.key)).map(r=>r.key),invalidBookKeys=closingOutstanding.filter(r=>r.side==='book'&&!eligible(r)).map(r=>r.key);
 // Remember observed/closed current-period identities so later periods do not
 // relabel known matched books as unexplained opening items. Unknown older rows stay unknown.
 const trackedBookKeys=new Set<string>();
 if(previousCalculation)for(const key of list(previousCalculation.trackedBookKeys??previousCalculation.bookItems?.map((r:V)=>r.key)??[],20000)){const normalized=itemKey(key,'book');if(!byBook.has(normalized))bad('Previously tracked journal is missing');trackedBookKeys.add(normalized);}
 for(const row of bookRows)if(row.accountingDate>=startsOn&&row.accountingDate<=endsOn)trackedBookKeys.add(bookItemKey(row.ledger,row.journalId));
 for(const row of openingItems.filter(r=>r.side==='book'))trackedBookKeys.add(row.key);
 const priorUntrackedBookCount=bookRows.filter(r=>r.accountingDate<startsOn&&!trackedBookKeys.has(bookItemKey(r.ledger,r.journalId))).length;
 const duplicateLikeCount=ip.duplicateLikeCount??0;if(!Number.isSafeInteger(duplicateLikeCount)||duplicateLikeCount<0||duplicateLikeCount>1000)bad('Bounded source duplicate observation count required');
 const bankOutstanding=sum(closingOutstanding.filter(r=>r.side==='bank')),bookOutstanding=sum(closingOutstanding.filter(r=>r.side==='book')),raw=BigInt(bankClosing)-BigInt(bookClosing),explained=bankOutstanding-bookOutstanding,residual=raw-explained;
 const openingBank=sum(openingItems.filter(r=>r.side==='bank')),openingBook=sum(openingItems.filter(r=>r.side==='book')),openingRaw=BigInt(bankOpening)-BigInt(bookOpening),openingExplained=openingBank-openingBook,openingResidual=openingRaw-openingExplained;
 return {startsOn,endsOn,openingItems:openingItems.sort(byKey),currentBankItems:currentBankItems.sort(byKey),currentBookItems:currentBookItems.sort(byKey),bankItems,bookItems,matches:[...d.matches].sort((a,b)=>a.bankKey.localeCompare(b.bankKey)),reversalPairs:[...d.reversalPairs].sort((a,b)=>a.bookKey.localeCompare(b.bookKey)),dispositions,closingOutstanding,unclassifiedKeys,invalidBookKeys,priorUntrackedBookCount,duplicateLikeCount,trackedBookKeys:[...trackedBookKeys].sort(),totals:{bankOpeningCents:bankOpening,bookOpeningCents:bookOpening,bankClosingCents:bankClosing,bookClosingCents:bookClosing,rawDifferenceCents:raw.toString(),bankOutstandingCents:bankOutstanding.toString(),bookOutstandingCents:bookOutstanding.toString(),explainedDifferenceCents:explained.toString(),residualDifferenceCents:residual.toString(),openingRawDifferenceCents:openingRaw.toString(),openingBankOutstandingCents:openingBank.toString(),openingBookOutstandingCents:openingBook.toString(),openingExplainedDifferenceCents:openingExplained.toString(),openingResidualDifferenceCents:openingResidual.toString()},unresolvedCount:closingOutstanding.length+priorUntrackedBookCount+duplicateLikeCount+(residual===0n?0:1)+(openingResidual===0n?0:1)};
}
