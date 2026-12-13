import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OB Weekly comparison \u00b7 Material receipts returned for correction", async () => {
  await checkOperatingWeeks("receipt-in-review-to-draft", "in_review", "draft");
});
