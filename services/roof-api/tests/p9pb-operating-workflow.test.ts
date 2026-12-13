import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PB Weekly comparison \u00b7 Time to accept a job closeout packet", async () => {
  await checkOperatingWeeks("closeout-in-review-to-accepted", "in_review", "accepted");
});
