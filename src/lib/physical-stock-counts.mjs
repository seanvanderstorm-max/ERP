import {uid,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';

export const countBuckets={usable:'Company usable',damaged:'Company damaged',quarantined:'Company quarantined',thirdParty:'Third-party stock'};
export const countStatuses={pending:'Pending review',accepted:'Accepted',returned:'Returned'};
export const countPath=branch=>'/v1/branches/'+branch+'/stock-counts';

function thousandths(value){
  const text=String(value??'').trim();
  if(!/^\d{1,12}(?:\.\d{1,3})?$/.test(text))throw Error('Enter nonnegative quantities with up to twelve whole digits and three decimal places.');
  const [whole,fraction='']=text.split('.');
  return BigInt(whole)*1000n+BigInt(fraction.padEnd(3,'0'));
}
function decimal(n){
  if(n<0n)return '-'+decimal(-n);
  const fraction=(n%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  return String(n/1000n)+(fraction?'.'+fraction:'');
}
export function countDifference(from,to){
  const changes=Object.fromEntries(Object.keys(countBuckets).map(key=>[key,thousandths(to[key])-thousandths(from[key])]));
  changes.companyOwned=changes.usable+changes.damaged+changes.quarantined;
  changes.physical=changes.companyOwned+changes.thirdParty;
  return Object.fromEntries(Object.entries(changes).map(([key,value])=>[key,decimal(value)]));
}
export function compareCountDate(a,b){
  return a.data.countDate.localeCompare(b.data.countDate)||a.revision-b.revision;
}
export async function checkedVariance(result,from,to){
  if(!result||result.financialEffect!=='none'||typeof result.canExplain!=='boolean')throw Error('The count comparison could not be verified.');
  for(const [actual,wanted] of [[result.from,from],[result.to,to]]){
    await checkedCount(actual,wanted.branchId,wanted.stockId);
    if(actual.status!=='accepted'||actual.sha256!==wanted.sha256)throw Error('The comparison uses a different accepted count.');
  }
  const delta=countDifference(from.data,to.data);
  if(!Object.entries(delta).every(([key,v])=>result.delta?.[key]===v))throw Error('The difference does not match the two accepted counts.');
  if(result.explanation!==null){
    const {sha256,...note}=result.explanation;
    if(!uid(note.id)||!uid(note.actor)||note.branchId!==from.branchId||note.stockId!==from.stockId||
      note.fromRevision!==from.revision||note.toRevision!==to.revision||note.fromSha256!==from.sha256||note.toSha256!==to.sha256||
      typeof note.reason!=='string'||!note.reason.trim()||await handoffReportHash(note)!==sha256)throw Error('The saved explanation could not be verified.');
  }
  return result;
}
export function countQuantities(data){
  const parts=Object.fromEntries(Object.keys(countBuckets).map(k=>[k,thousandths(data[k])]));
  const companyOwned=parts.usable+parts.damaged+parts.quarantined;
  return Object.fromEntries(Object.entries({...parts,companyOwned,physical:companyOwned+parts.thirdParty}).map(([k,v])=>[k,decimal(v)]));
}
export function countInput(form){
  const quantities=countQuantities(form);
  const data={};
  for(const key of ['itemCode','itemName','unit','location','countDate','sourceReference','ownershipBasis']){
    const value=form[key]?.trim();if(!value)throw Error('Complete the stock identity, count date, count sheet reference and ownership basis.');data[key]=value;
  }
  return {...data,bin:form.bin?.trim()||null,...Object.fromEntries(Object.keys(countBuckets).map(k=>[k,quantities[k]]))};
}
export async function checkedCount(e,branch,stockId){
  if(!validPin(e)||e.branchId!==branch||!uid(e.stockId)||stockId&&e.stockId!==stockId||!Object.hasOwn(countStatuses,e.status)||
    !validDueDate(e.data?.countDate)||e.financialEffect!=='none')throw Error('The stock count does not match the requested branch or edition.');
  const {sha256,...body}=e,quantities=countQuantities(e.data);
  if(!Object.entries(quantities).every(([key,value])=>e.quantities?.[key]===value)||await handoffReportHash(body)!==sha256)
    throw Error('The stock count totals or source checksum could not be verified.');
  return e;
}
export async function checkedCountPage(page,branch,cutoff){
  if(page?.branchId!==branch||page.cutoff!==cutoff||page.financialEffect!=='none'||!Array.isArray(page.items)||
    typeof page.canRecord!=='boolean'||page.nextAfterId!==null&&!uid(page.nextAfterId))throw Error('The stock register could not be verified.');
  const ids=new Set();
  await Promise.all(page.items.map(async row=>{
    if(ids.has(row.stockId)||!uid(row.stockId))throw Error('The stock register contains a duplicate or missing identity.');ids.add(row.stockId);
    await checkedCount(row.latest,branch,row.stockId);
    if(row.latest.data.countDate>cutoff)throw Error('A row is outside the selected cutoff.');
    if(row.accepted!==null){
      await checkedCount(row.accepted,branch,row.stockId);
      if(row.accepted.status!=='accepted'||row.accepted.data.countDate>cutoff)throw Error('The accepted balance differs from the requested cutoff.');
    }
  }));
  return page;
}
