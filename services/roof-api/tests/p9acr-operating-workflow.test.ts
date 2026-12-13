import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACR Weekly observations \u00b7 Time to produce a reviewable takeoff", async () => {
  await checkWeekStays("takeoff-intake-to-review-ready", "intake", "review_ready");
});
