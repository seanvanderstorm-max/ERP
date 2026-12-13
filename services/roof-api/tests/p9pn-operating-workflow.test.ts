import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PN Weekly comparison \u00b7 Cost allocations awaiting approval", async () => {
  await checkOperatingWeeks("allocation-in-review-open", "in_review", null);
});
