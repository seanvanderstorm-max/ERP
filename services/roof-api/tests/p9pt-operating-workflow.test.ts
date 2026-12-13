import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PT Weekly comparison \u00b7 Time to clear a variance explanation", async () => {
  await checkOperatingWeeks("variance-in-review-to-accepted", "in_review", "accepted");
});
