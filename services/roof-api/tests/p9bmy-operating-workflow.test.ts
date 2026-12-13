import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BMY Worksheet difference tracing \u00b7 Time to approve cost coding", async () => {
  await checkWeeklyWorksheet("allocation-in-review-to-accepted", "in_review", "accepted", true, true);
});
