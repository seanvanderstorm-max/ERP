import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OX Weekly comparison \u00b7 Time to accept punch item evidence", async () => {
  await checkOperatingWeeks("punch-in-review-to-accepted", "in_review", "accepted");
});
