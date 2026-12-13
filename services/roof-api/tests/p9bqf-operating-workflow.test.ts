import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BQF Worksheet contributor search \u00b7 Time to accept punch item evidence", async () => {
  await checkWeeklyWorksheet("punch-in-review-to-accepted", "in_review", "accepted", true, true, true);
});
