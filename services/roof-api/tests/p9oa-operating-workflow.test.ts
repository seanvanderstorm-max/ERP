import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OA Weekly comparison \u00b7 Time to verify received materials", async () => {
  await checkOperatingWeeks("receipt-in-review-to-accepted", "in_review", "accepted");
});
