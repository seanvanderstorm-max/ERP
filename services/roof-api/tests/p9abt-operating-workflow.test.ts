import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABT Weekly observations \u00b7 Estimate reviews returned for changes", async () => {
  await checkWeekStays("estimate-in-review-to-draft", "in_review", "draft");
});
