import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PP Weekly comparison \u00b7 Time to approve a cost change", async () => {
  await checkOperatingWeeks("change-in-review-to-accepted", "in_review", "accepted");
});
