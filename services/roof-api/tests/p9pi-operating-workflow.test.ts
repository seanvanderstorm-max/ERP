import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PI Weekly comparison \u00b7 Job-cost sources waiting for verification", async () => {
  await checkOperatingWeeks("source-in-review-open", "in_review", null);
});
