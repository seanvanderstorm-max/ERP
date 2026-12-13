import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDQ Reconciliation worksheet \u00b7 Purchase orders waiting for review", async () => {
  await checkWeeklyWorksheet("order-in-review-open", "in_review", null);
});
