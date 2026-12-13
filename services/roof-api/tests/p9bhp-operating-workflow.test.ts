import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHP Saved worksheet comparison \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-uncertain-open", "uncertain", null, true);
});
