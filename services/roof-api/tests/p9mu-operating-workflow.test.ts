import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MU Weekly comparison \u00b7 Proposals awaiting a reviewer", async () => {
  await checkOperatingWeeks("proposal-in-review-open", "in_review", null);
});
