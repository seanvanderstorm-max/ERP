import {proposalHash} from '../proposals/presentation.js';
import {contributions} from './contributions.js';
import type {Env} from './model.js';
export function adjustmentContext(env:Env){
 const coverage=contributions(env);
 const incoming=env.incoming.filter(m=>['intercompany_assertion','settlement_assertion','intercompany_withdrawal','settlement_withdrawal'].includes(m.kind)).map(m=>m.sha256);
 const layers=env.history.filter(e=>['match_reciprocal','eliminate_reciprocal','eliminate_service','approve_adjustment'].includes(e.action)).map(e=>e.sha256);
 return proposalHash({coverage:coverage.coverageSha256,incoming,layers});}
