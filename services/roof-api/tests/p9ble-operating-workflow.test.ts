import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BLE Worksheet difference tracing \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkWeeklyWorksheet("order-in-review-to-prepared", "in_review", "prepared", true, true);
});
