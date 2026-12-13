import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACA Weekly observations \u00b7 Proposals awaiting a reviewer", async () => {
  await checkWeekStays("proposal-in-review-open", "in_review", null);
});
