import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASP Record week comparison \u00b7 Material receipts awaiting acceptance", async () => {
  await checkRecordWeeks("receipt-in-review-open", "in_review", null);
});
