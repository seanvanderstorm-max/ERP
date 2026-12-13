import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEL Reconciliation worksheet \u00b7 Time to accept crew production records", async () => {
  await checkWeeklyWorksheet("field-in-review-to-accepted", "in_review", "accepted");
});
