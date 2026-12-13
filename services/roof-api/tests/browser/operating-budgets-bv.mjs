import {checkShock} from './operating-budgets-stress.mjs';
export const verify=harness=>checkShock(harness,'stress_sales',['NEW'],'100000','110000',
  'modeled a 10 percent increase in selling price for unit-based reroof sales, verified $1,100 versus $1,000 per month, and kept the approved baseline edition.');
