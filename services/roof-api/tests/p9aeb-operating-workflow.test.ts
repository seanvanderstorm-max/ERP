import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEB Weekly observations \u00b7 Installed progress awaiting verification", async () => {
  await checkWeekStays("progress-in-review-open", "in_review", null);
});
