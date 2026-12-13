import {rule,type Rule} from './model.js';
import {applyShock} from './scenarios.js';
export const actions:Rule[]=[rule('P9BV',(env,d)=>applyShock(env,d,'selling_price'))];
