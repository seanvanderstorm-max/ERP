import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PL Weekly comparison \u00b7 Time to approve cost coding", async () => {
  await checkOperatingWeeks("allocation-in-review-to-accepted", "in_review", "accepted");
});
