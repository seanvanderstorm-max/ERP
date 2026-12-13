import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QA Weekly comparison \u00b7 Invoice matches awaiting review", async () => {
  await checkOperatingWeeks("match-in-review-open", "in_review", null);
});
