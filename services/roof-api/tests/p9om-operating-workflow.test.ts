import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OM Weekly comparison \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkOperatingWeeks("plan-in-review-open", "in_review", null);
});
