import {verifyLine} from './operating-budgets-lines.mjs';
export const verify=harness=>verifyLine(harness,'plan_capex',[0,0,1200000,...Array(9).fill(0)],
  'scheduled a $12,000 lift purchase on its asset account in March, with zero purchase cost allocated to the other eleven months.');
