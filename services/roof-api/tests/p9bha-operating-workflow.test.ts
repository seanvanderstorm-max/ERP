import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHA Saved worksheet comparison \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeeklyWorksheet("contract-accepted-to-converted", "accepted", "converted", true);
});
