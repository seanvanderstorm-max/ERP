import {checkShock} from './operating-budgets-stress.mjs';
export const verify=harness=>checkShock(harness,'stress_direct_cost',['MATERIAL'],'60000','72000',
  'applied a 20 percent materials price change to the direct-cost driver and verified $720 versus $600 per month across all twelve months.');
