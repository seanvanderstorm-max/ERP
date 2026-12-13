import {proposalHash} from '../../proposals/presentation.js';
import {conflict,stockTextKey} from '../count-journal.js';
import {oneOf,unused} from './common.js';
import {field,pin,reference,type Definition} from './journal.js';
import {jobSource} from './p8n.js';
import {assetField,sourceEquipment} from './p8bp.js';
import {billIdentity,expenseCharge,externalAccess,usedBill} from './p8cd.js';
import {payableLine} from './stock-payable-source.js';
import {cents} from './stock-value-math.js';
import {moneyReview} from './stock-value-position.js';
export const actions:Definition[]=[{
  phase:'P8CE',action:expenseCharge,title:'Allocate equipment fuel or repair expense',review:true,access:externalAccess,actionGrants:moneyReview,
  fields:[assetField(),field('billLine','Accepted expense bill line','payable-bill'),field('jobId','Receiving job','job'),
    {...field('expenseType','Expense category','select'),choices:['fuel','repair']},field('amountCents','Amount allocated to this job','money'),field('evidence','Allocation reference','text')],
  async execute(env,d){
    const a=await sourceEquipment(env,d.equipment),bill=await payableLine(env,d.billLine,'bill','equipment'),job=await jobSource(env,d.jobId),amount=cents(d.amountCents),evidence=reference(d.evidence);
    const expenseType=oneOf(d.expenseType,['fuel','repair']),used=await usedBill(env,bill.pin);
    if(used.some(e=>e.operation!==expenseCharge||e.result.expenseType!==expenseType))return conflict('This supplier line already supports a different expense classification.');
    const prior=used.reduce((n,e)=>n+BigInt(e.result.externalCents),0n);
    if(amount<=0n||prior+amount>bill.amount)return conflict('The allocation exceeds the unassigned amount on the supplier line.');
    const billKey=billIdentity(bill.pin),identity=proposalHash([billKey,stockTextKey(evidence)]);
    await unused(env,expenseCharge,identity);
    return {status:'allocated',data:{equipment:pin(a),billLine:bill.pin,jobId:{id:job.id,revision:job.revision},expenseType,amountCents:String(amount),evidence},
      result:{identity,billKey,equipmentId:a.recordId,sourceJobId:bill.jobId,jobId:job.id,jobNumber:job.number,expenseType,effectiveDate:bill.date,sourceCents:String(bill.amount),
        externalCents:String(amount),internalCents:'0',remainingCents:String(bill.amount-prior-amount),nativeAPAlreadyRecorded:true,summary:expenseType+' allocated to job '+job.number+'.'}};
  }
}];
