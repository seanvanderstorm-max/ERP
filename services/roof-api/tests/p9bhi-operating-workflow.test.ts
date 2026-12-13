import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BHI Saved worksheet comparison \u00b7 Time to submit a purchase order", async () => {
  await checkWeeklyWorksheet("order-draft-to-in-review", "draft", "in_review", true);
});
