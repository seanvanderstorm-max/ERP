import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NR Weekly comparison \u00b7 Time to clear a purchase order for issuance", async () => {
  await checkOperatingWeeks("order-in-review-to-prepared", "in_review", "prepared");
});
