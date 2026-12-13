import {currentAssertions} from './intercompany.js';import {findMatchingPeer,pairIssues} from './matching.js';
import {note,noteField,type Env,type V,type Rule} from './model.js';
export function mismatches(env:Env){const seen=new Set<string>(),rows:V[]=[];
 for(const m of currentAssertions(env)){if(seen.has(m.id))continue;seen.add(m.id);const other=findMatchingPeer(env,m);
 if(!other){rows.push({reference:m.payload.reference,issues:['counterparty_missing'],source:{id:m.id,sha256:m.sha256},peer:null});continue;}
 seen.add(other.id);const [s,b]=m.payload.side==='seller'?[m,other]:[other,m];const issues=pairIssues(env,s,b);
 if(!issues.length&&!env.history.some(e=>e.action==='match_reciprocal'&&e.data.seller.sha256===s.sha256&&e.data.buyer.sha256===b.sha256))issues.push('confirmation_pending');
 if(issues.length)rows.push({reference:s.payload.reference,issues,source:{id:s.id,sha256:s.sha256},peer:{id:b.id,sha256:b.sha256},sellerCents:s.payload.amountCents,buyerCents:b.payload.amountCents});}
 return rows;}
export const actions:Rule[]=[{phase:'P9AN',action:'review_mismatches',title:'Review reciprocal discrepancies',scope:'group',fields:[noteField],async execute(env,d){
 const rows=mismatches(env);return {data:{reason:note(d.reason)},result:{count:rows.length,rows}};}}];
