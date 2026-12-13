import {verifyLine} from './operating-budgets-lines.mjs';
export const verify=harness=>verifyLine(harness,'plan_recurring_overhead',Array(12).fill(25000),
  'entered shop occupancy as a recurring $250 operating expense and verified twelve months and a $3,000 annual total.');
