import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BCS Reconciliation worksheet \u00b7 Time from scheduling to first inspection work", async () => {
  await checkWeeklyWorksheet("inspection-scheduled-to-in-progress", "scheduled", "in_progress");
});
