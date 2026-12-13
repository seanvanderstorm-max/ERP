import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ACM Weekly observations \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeekStays("delivery-viewed-open", "viewed", null);
});
