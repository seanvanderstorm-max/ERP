import {handoffReportHash} from './claim-handoff.mjs';
import {validLinkedLocation} from './claim-roof-location.mjs';

export const evidenceStatusNames={needed:'Needed',gathering:'Gathering',obtained:'Reported obtained',not_needed:'Reported not needed'};
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>0;
const pin=v=>v&&typeof v.id==='string'&&typeof v.versionId==='string'&&revision(v.revision)&&hash(v.sha256);
const fail=()=>{throw Error('The supplement package could not be verified. Refresh the preview.');};

export async function verifySupplementPackage(preview,claim,supplement){
  const r=preview?.report,c=r?.coverage,e=r?.evidence,s=r?.supplement;
  if(!hash(preview?.sourceSha256)||typeof preview?.capturedAt!=='string'||!Number.isFinite(Date.parse(preview.capturedAt))||
    r?.format!=='roofus-supplement-package-v1'||r.financialEffect!=='none'||r.delivery!=='not_sent'||
    r.claim?.id!==claim.id||!pin(r.claim)||r.job?.id!==claim.jobId||r.job.branchId!==claim.branchId||!revision(r.job.revision)||
    !pin(s)||s.id!==supplement.id||!revision(s.claimRevision)||typeof s.claimVersionId!=='string'||typeof s.sourceStale!=='boolean'||
    !cents(s.requestedCents)||s.responseCents!==null&&!cents(s.responseCents)||!hash(c?.journalSha256)||
    !Array.isArray(c.activeLines)||!Number.isSafeInteger(c.linkCount)||c.linkCount<0||!Number.isSafeInteger(c.reversalCount)||
    c.reversalCount<0||c.reversalCount>c.linkCount||!Array.isArray(e?.items)||e.count!==e.items.length||!e.statusCounts)return fail();
  const codes=new Set();let linked=0n;
  for(const line of c.activeLines){
    if(!validLinkedLocation(line)||codes.has(line.code)||!cents(line.amountCents)||line.amountCents==='0'||
      typeof line.linkId!=='string'||!revision(line.linkRevision)||!revision(line.worksheetRevision)||!hash(line.worksheetSha256))return fail();
    codes.add(line.code);linked+=BigInt(line.amountCents);
  }
  if(c.remainingRequestedCents!==String(BigInt(s.requestedCents)-linked))return fail();
  if(c.linkCount===0){
    if(c.status!=='unlinked'||c.grossLinkedCents!==null||c.reversedCents!==null||c.activeLinkedCents!==null||codes.size)return fail();
  }else if(!cents(c.grossLinkedCents)||!cents(c.reversedCents)||c.activeLinkedCents!==String(linked)||
    BigInt(c.grossLinkedCents)-BigInt(c.reversedCents)!==linked||c.status!==(linked?'linked':'all_reversed'))return fail();
  const counts={needed:0,gathering:0,obtained:0,not_needed:0};
  for(const row of e.items){
    if(!pin(row)||!Object.hasOwn(counts,row.status)||typeof row.title!=='string'||!revision(row.supplementRevision)||
      typeof row.supplementVersionId!=='string'||typeof row.sourceStale!=='boolean')return fail();
    counts[row.status]++;
  }
  if(!Object.keys(counts).every(k=>counts[k]===e.statusCounts[k])||await handoffReportHash(r)!==preview.sourceSha256)return fail();
  return r;
}
