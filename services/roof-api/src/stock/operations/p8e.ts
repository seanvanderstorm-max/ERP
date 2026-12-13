import {proposalHash} from '../../proposals/presentation.js';
import {conflict,countQuantities} from '../count-journal.js';
import {oneOf,pinnedOperation,unused} from './common.js';
import {field,history,operation,pin,reason,type Definition} from './journal.js';
const choices=['first','second','request_recount'];
const action='adjudicate_recounts';
export const actions:Definition[]=[{
  phase:'P8E',action,title:'Resolve competing recounts',review:true,
  fields:[operation('first','First observation','assign_blind_recount','observed'),operation('second','Second observation','assign_blind_recount','observed'),
    {...field('decision','Decision','select'),choices},field('reason','Review reason','textarea')],
  async execute(env,d){
    const a=await pinnedOperation(env,d.first,'assign_blind_recount','observed'),b=await pinnedOperation(env,d.second,'assign_blind_recount','observed');
    if(a.stockId!==b.stockId||a.actor===b.actor||a.recordId===b.recordId||a.actor===env.ctx.subject||b.actor===env.ctx.subject)
      return conflict('Choose two independent counters for the same stock, then have a third person review.');
    const left=(await history(env.c,env.branchId,a.recordId,1))[0]!.event,right=(await history(env.c,env.branchId,b.recordId,1))[0]!.event;
    if(left.data.sourceSha256!==right.data.sourceSha256||a.data.observation.countDate!==b.data.observation.countDate)
      return conflict('The observations must address the same source edition and physical count date.');
    const identity=proposalHash([a.recordId,b.recordId].sort());await unused(env,action,identity);
    const decision=oneOf(d.decision,choices),selected=decision==='first'?a:decision==='second'?b:null;
    return {stockId:a.stockId,status:selected?'resolved':'recount_required',data:{first:pin(a),second:pin(b),decision,reason:reason(d.reason)},result:{
      identity,firstUsable:a.data.observation.usable,secondUsable:b.data.observation.usable,selectedUsable:selected?.data.observation.usable??null,
      selectedQuantities:selected?countQuantities(selected.data.observation):null,countDate:a.data.observation.countDate,
      sourceRevision:left.data.sourceRevision,sourceSha256:left.data.sourceSha256,
      summary:selected?'Verified '+selected.data.observation.usable+' usable '+left.result.stock.unit+'.':'Another independent recount is required.'}};
  }
}];
