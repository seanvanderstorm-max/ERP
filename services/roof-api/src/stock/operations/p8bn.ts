import {id} from '../../claims/amendment-base.js';
import {proposalHash} from '../../proposals/presentation.js';
import {conflict} from '../count-journal.js';
import {field,history,operation,pin,reference,table,type Definition} from './journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {financialRead,moneyReview} from './stock-value-position.js';
import {signedCents} from './stock-controls.js';
const action='explain_stock_control_difference',causes=['timing','scope','missing_movement','valuation','external_entry'];
export const actions:Definition[]=[{phase:'P8BN',action,title:'Explain an inventory control difference',review:true,access:financialRead,actionGrants:moneyReview,
  fields:[operation('report','Stock reconciliation','reconcile_stock_gl_control','reconciled'),field('stockId','Affected stock','stock'),
    {...field('cause','Cause of difference','select'),choices:causes},field('amountCents','Explained difference (USD)','signed-money'),field('evidence','Evidence and follow-up','textarea')],
  async execute(env,d){
    const report=await pinnedOperation(env,d.report,'reconcile_stock_gl_control','reconciled'),stockId=id(d.stockId),cause=oneOf(d.cause,causes);
    const row=report.result.rows.find((r:{stockId:string})=>r.stockId===stockId);
    if(!row||!row.lastSource)return conflict('Choose a stock position with a movement in the retained reconciliation.');
    const source=(await history(env.c,env.branchId,row.lastSource.recordId,row.lastSource.revision)).at(-1)?.event;
    if(!source||source.sha256!==row.lastSource.sha256)return conflict('The selected movement does not match the retained position.');
    const amount=signedCents(d.amountCents),evidence=reference(d.evidence),difference=BigInt(report.result.differenceCents);
    const identity=proposalHash([report.recordId,stockId,cause,evidence.toLowerCase()]);await unused(env,action,identity);
    const records=await env.c.query('SELECT record_id FROM '+table+" WHERE branch_id=$1 AND operation=$2 AND revision=1 AND event#>>'{data,report,recordId}'=$3",[env.branchId,action,report.recordId]);
    let explained=0n;
    for(const record of records.rows)explained+=BigInt((await history(env.c,env.branchId,record.record_id,1))[0]!.event.result.amountCents);
    const left=difference-explained;
    if(!amount||left>0n&&(amount<0n||amount>left)||left<0n&&(amount>0n||amount<left)||!left)return conflict('Explain only an outstanding portion in the same direction as the control difference.');
    return {stockId,status:'explained',data:{report:pin(report),stockId,cause,amountCents:String(amount),evidence},result:{identity,cause,amountCents:String(amount),
      remainingCents:String(left-amount),differenceCents:String(difference),control:report.data.control,movement:pin(source),itemCode:row.itemCode,cutoff:report.result.cutoff,
      summary:'Attributed part of the retained control difference to '+row.itemCode+' and its source movement.'}};
  }}];
