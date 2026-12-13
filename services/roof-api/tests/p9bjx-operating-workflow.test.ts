import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BJX Saved worksheet comparison \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyWorksheet("package-in-review-open", "in_review", null, true);
});
