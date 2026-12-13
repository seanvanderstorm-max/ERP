import {amendmentText,signatureEvidence,validBaseEvidence} from './customer-amendments.mjs';
import {digest,same,validPin} from './collection-applications.mjs';
import {validDueDate} from './claim-worksheet-questions.mjs';
import {handoffReportHash} from './retained-report-hash.mjs';
import {dollarsToCents} from './supplement-format.mjs';
import {inventoryPath,verifiedCostRow} from './wip-cost-inventory.mjs';

export const materialPath=(job,cutoff)=>inventoryPath(job,cutoff)+'/materials';
export const movementNames={store_material:'Storage',install_material:'Installation',reverse_material:'Reversal',reconcile_material_source:'Source reconciliation'};
const cents=v=>typeof v==='string'&&/^(0|[1-9]\d*)$/.test(v),txt=v=>typeof v==='string'&&Boolean(v.trim());
const locationKey=v=>v.normalize('NFKC').trim().replace(/\s+/gu,' ').toLowerCase();
const material=(s,j,cutoff)=>verifiedCostRow(s,j,cutoff)&&['material','materials'].includes(s.category)&&BigInt(s.amountCents)>0n;
export function validMaterialPosition(p){
  if(!p||!['sourceCents','storedCents','installedFromStorageCents','untrackedCents'].every(k=>cents(p[k]))||!Array.isArray(p.locations))return false;
  const names=new Set();let sum=0n;
  for(const l of p.locations){if(!txt(l.location)||names.has(l.location)||!cents(l.storedCents))return false;names.add(l.location);sum+=BigInt(l.storedCents);}
  return sum===BigInt(p.storedCents)&&sum+BigInt(p.installedFromStorageCents)+BigInt(p.untrackedCents)===BigInt(p.sourceCents);
}
function validRef(v,job,cutoff){return validPin(v)&&v.apiPath===inventoryPath(job,cutoff)+'/revisions/'+v.revision;}
export function validMaterialRow(v,job,cutoff){
  if(!v||!material(v.source,job,cutoff)||v.key!==v.source.economicKey||!Array.isArray(v.applicableRules))return false;
  if(v.classification===null)return v.classificationPath===null;
  const c=v.classification;return c.key===v.key&&same(c.source,v.source)&&c.amountCents===v.source.amountCents&&typeof v.classificationPath==='string'&&
    v.classificationPath.startsWith('/v1/jobs/'+job.id+'/wip-workpaper/cost-classifications/'+cutoff+'/revisions/')&&/\/revisions\/[1-9]\d*$/.test(v.classificationPath);
}
export async function validMovement(e,job,through,key){
  if(!validPin(e)||e.jobId!==job.id||e.customerId!==job.customerId||e.branchId!==job.branchId||e.key!==key||!Object.hasOwn(movementNames,e.action)||
    !validDueDate(e.cutoff)||!validDueDate(e.movementDate)||e.movementDate>through||e.movementDate>e.cutoff||!material(e.source,job,e.cutoff)||e.source.economicKey!==key||
    !validRef(e.inventory,job,e.cutoff)||!validPin(e.policy)||!txt(e.actor)||!txt(e.reason)||!validBaseEvidence(e.evidence)||!Number.isFinite(Date.parse(e.createdAt))||
    !validMaterialPosition(e.position)||e.position.sourceCents!==e.source.amountCents&&(e.action!=='reverse_material'||!digest(e.trackingSourceSha256)||e.trackingSourceSha256===e.source.sha256)||
    e.financialEffect!=='none'||(e.revision===1?e.previousSha256!==null:!digest(e.previousSha256)))return false;
  const {sha256,...data}=e;return await handoffReportHash(data)===sha256;
}
export async function validMaterialDetail(r,job,cutoff,key){
  if(!validMaterialRow(r,job,cutoff)||r.key!==key||!validRef(r.inventory,job,cutoff)||!validPin(r.policy)||typeof r.sourceCurrent!=='boolean'||typeof r.canRecord!=='boolean'||
    !Array.isArray(r.history)||r.financialEffect!=='none')return false;
  if(r.historyRestricted)return !r.history.length&&r.position===null&&!r.canRecord;
  if(!validMaterialPosition(r.position)||!Number.isSafeInteger(r.revision)||r.revision<0||r.history.length!==r.revision)return false;
  let prior=null,stored=0n,installed=0n;const originals=new Map(),reversed=new Set();
  for(const e of r.history){
    if(!await validMovement(e,job,cutoff,key)||e.previousSha256!==(prior?.sha256??null)||e.revision!==(prior?.revision??0)+1||prior&&e.movementDate<prior.movementDate||!cents(e.amountCents))return false;
    const n=BigInt(e.amountCents);
    if(e.action==='reconcile_material_source'){if(n!==0n||e.location!==null||e.target!==null)return false;}
    else {
      const rev=e.action==='reverse_material',original=rev?originals.get(e.target?.sha256):e;
      if(!original||n===0n||!txt(e.location)||rev&&(reversed.has(original.sha256)||locationKey(original.location)!==locationKey(e.location)||original.amountCents!==e.amountCents||original.id!==e.target.id))return false;
      const adjustment=rev?-n:n;if(original.action==='store_material')stored+=adjustment;
      else if(original.action==='install_material'){stored-=adjustment;installed+=adjustment;}else return false;
      if(rev)reversed.add(original.sha256);else originals.set(e.sha256,e);
    }
    if(e.position.sourceCents!==e.source.amountCents&&(!prior||e.trackingSourceSha256!==(prior.trackingSourceSha256??prior.source.sha256)||e.position.sourceCents!==prior.position.sourceCents)||
      e.position.storedCents!==String(stored)||e.position.installedFromStorageCents!==String(installed))return false;prior=e;
  }
  return r.sha256===(prior?.sha256??null)&&(!prior||same(r.position,prior.position))&&(!r.laterMovements||!r.canRecord)&&
    (!r.sourceCurrent||r.position.sourceCents===r.source.amountCents);
}
export function movementCommand(r,cutoff,action,target,d){
  if(!r.canRecord||r.laterMovements||!r.position||!validDueDate(d.movementDate)||d.movementDate>cutoff||r.history.at(-1)?.movementDate>d.movementDate)throw Error('Choose a chronological movement date through the open cutoff.');
  if(!['reverse_material','reconcile_material_source'].includes(action)&&r.lastSourceSha256&&!r.sourceCurrent)throw Error('Reconcile the corrected source before recording another movement.');
  const cmd={action,expectedRevision:r.revision,expectedSha256:r.sha256,inventoryRevision:r.inventory.revision,inventorySha256:r.inventory.sha256,sourceSha256:r.source.sha256,
    movementDate:d.movementDate,reason:amendmentText(d.reason,500,'the material movement reason'),evidence:signatureEvidence(d.evidence)};
  if(action==='reverse_material'){
    if(!target||!['store_material','install_material'].includes(target.action)||r.history.some(e=>e.target?.sha256===target.sha256))throw Error('Choose an unreversed original storage or installation.');
    return {...cmd,targetId:target.id,targetSha256:target.sha256};
  }
  if(action==='reconcile_material_source'){
    if(r.sourceCurrent||BigInt(r.source.amountCents)<BigInt(r.position.storedCents)+BigInt(r.position.installedFromStorageCents))throw Error('The corrected original cost must cover the retained stored and installed amounts.');
    return cmd;
  }
  const amountCents=dollarsToCents(d.amount.trim()),location=amendmentText(d.location,160,'the storage location');
  if(amountCents==='0')throw Error('Enter a positive amount from the original material line.');
  if(action==='store_material'&&BigInt(amountCents)>BigInt(r.position.untrackedCents))throw Error('The storage amount exceeds the untracked original cost.');
  if(action==='install_material'&&BigInt(amountCents)>BigInt(r.position.locations.find(l=>l.location===location)?.storedCents??0))throw Error('The installation exceeds the amount held at this storage location.');
  return {...cmd,amountCents,location};
}
