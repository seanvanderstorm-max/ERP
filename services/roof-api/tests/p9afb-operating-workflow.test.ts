import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AFB Weekly observations \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeekStays("variance-in-review-open", "in_review", null);
});
