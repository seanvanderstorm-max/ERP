import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVX Records outside contributor search \u00b7 Inspections with unfinished findings", async () => {
  await checkWeeklyWorksheet("inspection-in-progress-open", "in_progress", null, true, true, true, true, true);
});
