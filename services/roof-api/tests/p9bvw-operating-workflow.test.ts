import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVW Records outside contributor search \u00b7 Inspection appointments cancelled before field work", async () => {
  await checkWeeklyWorksheet("inspection-scheduled-to-cancelled", "scheduled", "cancelled", true, true, true, true, true);
});
