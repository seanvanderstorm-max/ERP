import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACZ Weekly observations \u00b7 Purchase orders waiting for review", async () => {
  await checkWeekStays("order-in-review-open", "in_review", null);
});
