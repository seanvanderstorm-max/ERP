import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVV Records outside contributor search \u00b7 Completed inspections reopened", async () => {
  await checkWeeklyWorksheet("inspection-completed-to-in-progress", "completed", "in_progress", true, true, true, true, true);
});
