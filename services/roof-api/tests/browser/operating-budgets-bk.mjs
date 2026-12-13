import {verifyLine} from './operating-budgets-lines.mjs';
export const verify=harness=>verifyLine(harness,'plan_headcount',Array(12).fill(600000),
  'budgeted two crew members at $3,000 each per month, then verified $6,000 monthly and $72,000 annual labor in the saved staffing line.');
