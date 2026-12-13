import {comparativeIncome} from './income-comparison.js';
import {note,rule} from './model.js';
export const actions=[rule('P9CN',(env,d)=>({data:{reason:note(d.reason)},result:{statement:comparativeIncome(env)}}))];
