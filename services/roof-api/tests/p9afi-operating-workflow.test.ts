import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFI Weekly observations \u00b7 Time to accept an accounting handoff", async () => {
  await checkWeekStays("package-in-review-to-accepted", "in_review", "accepted");
});
