import {verifyLine} from './operating-budgets-lines.mjs';
export const verify=harness=>verifyLine(harness,'plan_depreciation',[0,0,...Array(10).fill(100000)],
  'spread the lift’s twelve-month depreciable cost from March at $1,000 per month and verified only $10,000 fell inside this fiscal year.');
