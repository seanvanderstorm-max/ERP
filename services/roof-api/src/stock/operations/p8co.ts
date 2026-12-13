import {financeMember} from '../../finance/service.js';
import {conflict} from '../count-journal.js';
import {pinnedOperation} from './common.js';
import {field,operation,pin,reference,type Definition} from './journal.js';
import {assetEvents} from './p8ci.js';
import {assetDocument,docsAccess} from './p8cl.js';
import {dispose} from './p8cn.js';
import {cents} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
const action='reconcile_asset_disposal';
export const actions:Definition[]=[{
  phase:'P8CO',action,title:'Reconcile disposal to controller source',access:docsAccess,review:true,actionGrants:moneyReview,fields:[operation('disposal','Recorded asset disposal',dispose,'disposed'),field('reference','Controller source reference','text'),
    field('sourceCostCents','Controller original cost','money'),field('sourceDepreciationCents','Controller accumulated depreciation','money'),field('sourceImpairmentCents','Controller cumulative impairment','money'),
    field('sourceProceedsCents','Controller net proceeds','money'),field('document','Disposal control document','asset_document')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const a=await pinnedOperation(env,d.disposal,dispose,'disposed'),r=a.result;
    if(a.actor===env.ctx.subject)return conflict('An independent controller must reconcile the disposal.');
    const doc=await assetDocument(env,r.sourceJobId,d.document);if(doc.versionId===a.data.document.versionId)return conflict('Select an independent control document distinct from the original sale or retirement evidence.');
    const prior=await assetEvents(env,[action],'disposalId',a.recordId);
    if(prior.some(e=>e.status==='matched'||e.data.document.sha256===doc.sha256&&e.data.document.versionId===doc.versionId))return conflict('This disposal has been matched or this source edition has already been reviewed.');
    const source=[d.sourceCostCents,d.sourceDepreciationCents,d.sourceImpairmentCents,d.sourceProceedsCents].map(cents),[cost,dep,imp,proceeds]=source as [bigint,bigint,bigint,bigint];
    if(dep+imp>cost)return conflict('The controller depreciation and impairment exceed original cost.');
    const expected=[r.costCents,r.accumulatedCents,r.impairmentCents,r.proceedsCents],labels=['Original cost','Accumulated depreciation','Cumulative impairment','Net proceeds'];
    const rows=source.map((n,i)=>({component:labels[i],bookCents:expected[i],sourceCents:String(n),differenceCents:String(BigInt(expected[i])-n)})),matched=rows.every(x=>x.differenceCents==='0'),gain=proceeds-(cost-dep-imp),bookGain=BigInt(r.gainLossCents),ref=reference(d.reference);
    return {status:matched?'matched':'variance_identified',data:{disposal:pin(a),reference:ref,sourceCostCents:String(cost),sourceDepreciationCents:String(dep),sourceImpairmentCents:String(imp),sourceProceedsCents:String(proceeds),document:doc},
      result:{disposalId:a.recordId,bookId:r.bookId,equipmentId:r.equipmentId,sourceJobId:r.sourceJobId,sourceReference:ref,rows,gainLossCents:String(bookGain),sourceGainLossCents:String(gain),differenceCents:String(bookGain-gain),
        outcome:bookGain>0n?'gain':bookGain<0n?'loss':'break_even',summary:(matched?'Matched':'Variance on')+' '+r.tag+' disposal against '+ref+'.'}};
  }
}];
