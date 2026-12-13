import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PY Weekly comparison \u00b7 Time to approve a supplier invoice match", async () => {
  await checkOperatingWeeks("match-in-review-to-accepted", "in_review", "accepted");
});
