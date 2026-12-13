import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {availability,commitments} from './availability.js';
import {decimal,positiveAmount,scaled} from './balance.js';
import {pinnedOperation,unused} from './common.js';
import {amount,date,field,operation,pin,reference,type Definition} from './journal.js';
const assess='assess_availability',release='release_evidenced_commitment';
export const actions:Definition[]=[{
  phase:'P8K',action:assess,title:'Check available stock',fields:[operation('opening','Opening stock','establish_opening_stock','opened'),
    field('committed','Evidenced committed quantity','decimal'),field('commitmentReference','Commitment reference','text'),field('effectiveDate','Availability date','date')],
  async execute(env,d){
    const o=await pinnedOperation(env,d.opening,'establish_opening_stock','opened'),q=amount(d.committed),ref=reference(d.commitmentReference),day=date(d.effectiveDate);
    const evidenceKey=proposalHash([o.stockId,stockTextKey(ref)]),all=await commitments(env,o.stockId,'9999-12-31'),a=await availability(env,o.stockId,day);
    const prior=all.find(e=>e.action===assess&&e.result.evidenceKey===evidenceKey);
    if(prior&&(prior.data.committed!==q||day<prior.result.effectiveDate))return conflict('The commitment reference already designates a different quantity or a later effective date.');
    const added=prior?'0':q,committed=decimal(scaled(a.committed)+scaled(added)),available=decimal(scaled(a.available)-scaled(added));
    if(scaled(available)<0n)return conflict('The evidenced commitment exceeds available usable stock.');
    return {stockId:o.stockId,status:'assessed',data:{opening:pin(o),committed:q,commitmentReference:ref,effectiveDate:day},result:{...a,committed,available,
      commitmentChange:added,evidenceKey,effectiveDate:day,baseUnit:o.result.baseUnit,summary:available+' '+o.result.baseUnit+' available after '+committed+' committed.'}};
  }
},{
  phase:'P8K',action:release,title:'Release an evidenced commitment',fields:[operation('assessment','Original commitment assessment',assess,'assessed'),
    field('quantity','Quantity to release','decimal'),field('effectiveDate','Release date','date'),field('evidence','Release reference','text')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.assessment,assess,'assessed'),q=positiveAmount(d.quantity),day=date(d.effectiveDate),evidence=reference(d.evidence);
    if(day<a.result.effectiveDate||a.result.commitmentChange==='0')return conflict('Select the original evidenced commitment and a valid release date.');
    const all=await commitments(env,a.stockId,'9999-12-31');
    const used=all.filter(e=>e.result.evidenceKey===a.result.evidenceKey).reduce((n,e)=>n+scaled(e.result.commitmentChange),0n)-all.filter(e=>e.result.externalKey===a.result.evidenceKey).reduce((n,e)=>n+scaled(e.result.externalCovered),0n);
    if(scaled(q)>used)return conflict('This release exceeds the remaining commitment.');
    const identity=proposalHash([a.recordId,stockTextKey(evidence)]);await unused(env,release,identity);
    const current=await availability(env,a.stockId,day);
    return {stockId:a.stockId,status:'released',data:{assessment:pin(a),quantity:q,effectiveDate:day,evidence},result:{identity,evidenceKey:a.result.evidenceKey,
      commitmentChange:'-'+q,effectiveDate:day,committed:decimal(scaled(current.committed)-scaled(q)),available:decimal(scaled(current.available)+scaled(q)),baseUnit:a.result.baseUnit,
      summary:'Released '+q+' '+a.result.baseUnit+' from '+a.data.commitmentReference+'.'}};
  }
}];
