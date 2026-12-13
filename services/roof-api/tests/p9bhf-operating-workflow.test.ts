import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHF Saved worksheet comparison \u00b7 Takeoff processing failures after intake", async () => {
  await checkWeeklyWorksheet("takeoff-intake-to-failed", "intake", "failed", true);
});
