import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ADX Weekly observations \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkWeekStays("field-in-review-open", "in_review", null);
});
