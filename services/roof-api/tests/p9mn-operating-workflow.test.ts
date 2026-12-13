import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MN Weekly comparison \u00b7 Estimate reviews returned for changes", async () => {
  await checkOperatingWeeks("estimate-in-review-to-draft", "in_review", "draft");
});
