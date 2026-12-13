import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PZ Weekly comparison \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkOperatingWeeks("match-in-review-to-draft", "in_review", "draft");
});
