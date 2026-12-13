import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEE Weekly observations \u00b7 Punch evidence returned for correction", async () => {
  await checkWeekStays("punch-in-review-to-draft", "in_review", "draft");
});
