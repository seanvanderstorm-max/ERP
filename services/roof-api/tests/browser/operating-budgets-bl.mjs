import {verifyLine} from './operating-budgets-lines.mjs';
export const verify=harness=>verifyLine(harness,'plan_labor_burden',Array(12).fill(75000),
  'applied 12.5 percent employer burden to the $6,000 crew payroll plan and verified $750 each month, or $9,000 for the year.');
