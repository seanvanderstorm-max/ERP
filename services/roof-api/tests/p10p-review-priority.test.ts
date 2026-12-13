import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10P explainable review priority Inspections with unfinished findings", async () => {
  await checkWeeklyWorksheet("inspection-in-progress-open", "in_progress", null);
});
