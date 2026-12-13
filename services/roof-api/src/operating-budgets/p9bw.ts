import {rule,type Rule} from './model.js';
import {applyShock} from './scenarios.js';
export const actions:Rule[]=[rule('P9BW',(env,d)=>applyShock(env,d,'direct_cost'))];
