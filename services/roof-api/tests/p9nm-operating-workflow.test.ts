import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NM Weekly comparison \u00b7 Time to verify extracted quantities", async () => {
  await checkOperatingWeeks("takeoff-review-ready-to-reviewed", "review_ready", "reviewed");
});
