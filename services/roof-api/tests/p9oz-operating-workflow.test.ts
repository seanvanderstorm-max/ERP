import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OZ Weekly comparison \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkOperatingWeeks("punch-in-review-open", "in_review", null);
});
