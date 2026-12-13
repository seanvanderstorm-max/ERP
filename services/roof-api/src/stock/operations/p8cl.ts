import {id,positive,sha,type V} from '../../claims/amendment-base.js';
import {exact} from '../../estimates/calculation.js';
import {authorizeJob} from '../../documents/service.js';
import {financeMember} from '../../finance/service.js';
import {evidenceSnapshot} from '../../material-receipts/service.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {pinnedOperation,unused} from './common.js';
import {date,field,operation,pin,reference,type Definition,type Env} from './journal.js';
import {access as base} from './p8ci.js';
import {book,bookField,bookPosition} from './p8ck.js';
import {cents} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
export const docsAccess=[...base,'jobs:read','documents:read'],tax='link_asset_tax_schedule';
export async function assetDocument(env:Env,jobId:string,value:V){
  exact(value,['documentId','versionId','sha256']);await authorizeJob(env.c,env.ctx,jobId,'documents:read');
  const doc=await evidenceSnapshot(env.c,jobId,{documentId:id(value.documentId),versionId:id(value.versionId)},true);
  if(!doc||!sha(value.sha256)||doc.sha256!==value.sha256)return conflict('Select the clean current document version and checksum.');
  return {documentId:value.documentId,versionId:value.versionId,sha256:doc.sha256,version:doc.number,filename:doc.filename};
}
export const actions:Definition[]=[{
  phase:'P8CL',action:tax,title:'Link an independently prepared tax schedule',access:docsAccess,review:true,actionGrants:moneyReview,
  fields:[bookField(),field('reference','Tax schedule reference','text'),field('version','Tax schedule version','text'),field('asOf','Tax schedule balances at','date'),
    field('basisCents','Reported tax basis','money'),field('deductionsCents','Accumulated tax deductions','money'),field('preparedBy','External schedule preparer','text'),field('document','Tax schedule document','asset_document')],
  async execute(env,d){
    await financeMember(env.c,env.ctx,'finance:review',false);const b=await pinnedOperation(env,d.book,book,'scheduled'),day=date(d.asOf),basis=cents(d.basisCents),deductions=cents(d.deductionsCents);
    if(day<b.result.inService||deductions>basis)return conflict('Choose a tax schedule on or after service with deductions within the supplied tax basis.');
    const ref=reference(d.reference),version=reference(d.version),preparer=reference(d.preparedBy),document=await assetDocument(env,b.result.sourceJobId,d.document),identity=proposalHash([b.recordId,stockTextKey(ref),stockTextKey(version),day]);
    await unused(env,tax,identity);return {status:'linked',data:{book:pin(b),reference:ref,version,asOf:day,basisCents:String(basis),deductionsCents:String(deductions),preparedBy:preparer,document},result:{identity,bookId:b.recordId,
      equipmentId:b.result.equipmentId,sourceJobId:b.result.sourceJobId,asOf:day,reference:ref,version,preparedBy:preparer,basisCents:String(basis),deductionsCents:String(deductions),taxCarryingCents:String(basis-deductions),
      summary:'Linked '+ref+' version '+version+' for '+b.result.tag+' at '+day+'.'}};
  }
},{
  phase:'P8CL',action:'compare_asset_books',title:'Compare tax and book balances',access:docsAccess,actionGrants:moneyReview,fields:[bookField(),operation('taxSchedule','Reported tax schedule',tax,'linked')],
  async execute(env,d){await financeMember(env.c,env.ctx,'finance:review',false);const b=await pinnedOperation(env,d.book,book,'scheduled'),t=await pinnedOperation(env,d.taxSchedule,tax,'linked');
    if(t.result.bookId!==b.recordId)return conflict('Select the tax schedule for this same asset book.');
    const current=await bookPosition(env,b,t.result.asOf);
    return {status:'compared',data:{book:pin(b),taxSchedule:pin(t)},result:{bookId:b.recordId,asOf:t.result.asOf,bookCarryingCents:current.carryingCents,taxCarryingCents:t.result.taxCarryingCents,
      differenceCents:String(BigInt(current.carryingCents)-BigInt(t.result.taxCarryingCents)),rows:[{basis:'Book',source:b.result.method,carryingCents:current.carryingCents},
        {basis:'Tax',source:t.result.reference+' '+t.result.version,carryingCents:t.result.taxCarryingCents}],summary:'Compared book and reported tax balances for '+b.result.tag+' at '+t.result.asOf+'.'}};}
}];
