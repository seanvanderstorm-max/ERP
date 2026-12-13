import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MM Weekly comparison \u00b7 Time to approve a submitted estimate", async () => {
  await checkOperatingWeeks("estimate-in-review-to-approved", "in_review", "approved");
});
