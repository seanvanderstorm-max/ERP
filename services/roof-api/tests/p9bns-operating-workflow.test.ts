import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BNS Worksheet difference tracing \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyWorksheet("package-in-review-open", "in_review", null, true, true);
});
