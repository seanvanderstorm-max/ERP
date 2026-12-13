import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PR Weekly comparison \u00b7 Cost changes awaiting review", async () => {
  await checkOperatingWeeks("change-in-review-open", "in_review", null);
});
