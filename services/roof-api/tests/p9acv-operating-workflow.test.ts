import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACV Weekly observations \u00b7 Unrecovered takeoff failures", async () => {
  await checkWeekStays("takeoff-failed-open", "failed", null);
});
