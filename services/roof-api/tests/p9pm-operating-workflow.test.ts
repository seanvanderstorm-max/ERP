import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PM Weekly comparison \u00b7 Cost allocations returned for recoding", async () => {
  await checkOperatingWeeks("allocation-in-review-to-draft", "in_review", "draft");
});
