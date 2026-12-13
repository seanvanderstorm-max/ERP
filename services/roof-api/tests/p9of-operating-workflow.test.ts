import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OF Weekly comparison \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkOperatingWeeks("case-in-review-to-accepted", "in_review", "accepted");
});
