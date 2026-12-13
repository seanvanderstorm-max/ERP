import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BZA Records outside contributor search \u00b7 Time to accept an accounting handoff", async () => {
  await checkWeeklyWorksheet("package-in-review-to-accepted", "in_review", "accepted", true, true, true, true, true);
});
