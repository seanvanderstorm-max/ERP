import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PE Weekly comparison \u00b7 Closeouts awaiting independent review", async () => {
  await checkOperatingWeeks("closeout-in-review-open", "in_review", null);
});
