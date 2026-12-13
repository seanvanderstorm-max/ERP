import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVU Records outside contributor search \u00b7 Time from first field findings to completion", async () => {
  await checkWeeklyWorksheet("inspection-in-progress-to-completed", "in_progress", "completed", true, true, true, true, true);
});
