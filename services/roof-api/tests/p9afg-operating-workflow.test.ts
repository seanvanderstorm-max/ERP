import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFG Weekly observations \u00b7 Invoice matches awaiting review", async () => {
  await checkWeekStays("match-in-review-open", "in_review", null);
});
