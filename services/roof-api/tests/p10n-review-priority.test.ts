import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10N explainable review priority Completed inspections reopened", async () => {
  await checkWeeklyWorksheet("inspection-completed-to-in-progress", "completed", "in_progress");
});
