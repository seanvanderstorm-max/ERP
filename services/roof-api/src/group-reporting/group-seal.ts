import {proposalHash} from '../proposals/presentation.js';
import {approvedClose} from './group-close.js';
import {accountTrace} from './group-lineage.js';
import {edition,type Env,type V} from './model.js';

export async function sealedEvidence(env:Env,value:V){
  const result=await approvedClose(env,value);
  const traces=result.trial.rows.map((row:V)=>accountTrace(result.trial,row.code));
  const approved={...edition(result.approval),actor:result.approval.actor,at:result.approval.createdAt,reason:result.approval.data.reason};
  const prepared={...edition(result.prepared),actor:result.prepared.actor,at:result.prepared.createdAt,reason:result.prepared.data.reason};
  const evidence={approval:approved,prepared,packet:result.packet,trial:result.trial,balance:result.balance,income:result.income,traces};
  return {...evidence,evidenceSha256:proposalHash(evidence)};
}
