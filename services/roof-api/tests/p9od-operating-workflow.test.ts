import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OD Weekly comparison \u00b7 Material receipts awaiting acceptance", async () => {
  await checkOperatingWeeks("receipt-in-review-open", "in_review", null);
});
