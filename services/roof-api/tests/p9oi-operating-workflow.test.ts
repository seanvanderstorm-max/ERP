import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OI Weekly comparison \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkOperatingWeeks("case-in-review-open", "in_review", null);
});
