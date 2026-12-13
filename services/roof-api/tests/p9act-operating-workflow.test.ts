import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACT Weekly observations \u00b7 Takeoff processing failures after intake", async () => {
  await checkWeekStays("takeoff-intake-to-failed", "intake", "failed");
});
