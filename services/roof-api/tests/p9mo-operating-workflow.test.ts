import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MO Weekly comparison \u00b7 Estimates waiting for pricing approval", async () => {
  await checkOperatingWeeks("estimate-in-review-open", "in_review", null);
});
