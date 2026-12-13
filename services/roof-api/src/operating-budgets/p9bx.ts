import {rule,type Rule} from './model.js';
import {applyShock} from './scenarios.js';
export const actions:Rule[]=[rule('P9BX',(env,d)=>applyShock(env,d,'workforce'))];
