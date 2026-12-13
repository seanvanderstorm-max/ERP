import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MR Weekly comparison \u00b7 Time to clear a proposal for delivery", async () => {
  await checkOperatingWeeks("proposal-in-review-to-prepared", "in_review", "prepared");
});
