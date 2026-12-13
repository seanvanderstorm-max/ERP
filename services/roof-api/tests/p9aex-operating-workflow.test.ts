import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEX Weekly observations \u00b7 Cost changes awaiting review", async () => {
  await checkWeekStays("change-in-review-open", "in_review", null);
});
