import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9QC Weekly comparison \u00b7 Time to accept an accounting handoff", async () => {
  await checkOperatingWeeks("package-in-review-to-accepted", "in_review", "accepted");
});
