import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9NL Weekly comparison \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkOperatingWeeks("takeoff-intake-to-review-ready", "intake", "review_ready");
});
