import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGR Saved worksheet comparison \u00b7 Inspections with unfinished findings", async () => {
  await checkWeeklyWorksheet("inspection-in-progress-open", "in_progress", null, true);
});
