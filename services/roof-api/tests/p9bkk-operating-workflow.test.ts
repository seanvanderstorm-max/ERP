import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BKK Worksheet difference tracing \u00b7 Completed inspections reopened", async () => {
  await checkWeeklyWorksheet("inspection-completed-to-in-progress", "completed", "in_progress", true, true);
});
