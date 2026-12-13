import {validEstimateLine} from './claim-estimate-editions.mjs';
import {validRowLocation,sameRowLocation} from './claim-roof-location.mjs';
import {scopeReviewReasons} from './claim-scope-discrepancies.mjs';

const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const pin=p=>Boolean(p&&typeof p.id==='string'&&Number.isSafeInteger(p.revision)&&p.revision>0&&hash(p.sha256));
const source=p=>pin(p)&&typeof p.sourceReference==='string'&&typeof p.estimateDate==='string';
export function validPackageDiscrepancies(data,report,sourceSha256,edition){
  if(!data||data.financialEffect!=='none'||data.sourceSha256!==sourceSha256||
    (edition?!pin(data.edition)||!['id','revision','sha256'].every(k=>data.edition[k]===edition[k]):data.edition!==null)||
    !Array.isArray(data.items)||data.items.length!==report.coverage.activeLines.length)return false;
  const links=new Map(report.coverage.activeLines.map(l=>[l.code,l])),seen=new Set();
  for(const item of data.items){
    const row=item?.line,link=links.get(item?.key);
    if(!link||seen.has(item.key)||!validRowLocation(row)||row.code!==item.key||!pin(item.link)||item.link.id!==link.linkId||
      item.link.revision!==link.linkRevision||!pin(item.worksheet)||item.worksheet.revision!==link.worksheetRevision||
      item.worksheet.sha256!==link.worksheetSha256||!source(item.carrierSource)||!source(item.contractorSource)||
      row.disposition!=='pursue_supplement'||typeof row.note!=='string'||!row.note.trim()||!Array.isArray(item.reviewReasons)||
      (!row.carrier&&!row.contractor))return false;
    if(![row.carrier,row.contractor].every(s=>s===null||validEstimateLine(s)&&sameRowLocation(row,s)))return false;
    if(row.differenceCents!==link.amountCents||row.differenceCents!==String(BigInt(row.contractor?.amountCents??0)-BigInt(row.carrier?.amountCents??0)))return false;
    const reasons=scopeReviewReasons(row);
    if(reasons.length!==item.reviewReasons.length||!reasons.every((r,i)=>r===item.reviewReasons[i]))return false;
    seen.add(item.key);
  }
  return true;
}
