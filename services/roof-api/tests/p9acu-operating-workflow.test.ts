import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACU Weekly observations \u00b7 Takeoffs awaiting quantity review", async () => {
  await checkWeekStays("takeoff-review-ready-open", "review_ready", null);
});
