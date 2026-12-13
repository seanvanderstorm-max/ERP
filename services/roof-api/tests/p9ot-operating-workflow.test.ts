import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OT Weekly comparison \u00b7 Time to verify installed progress", async () => {
  await checkOperatingWeeks("progress-in-review-to-accepted", "in_review", "accepted");
});
