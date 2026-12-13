import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AEN Weekly observations \u00b7 Job-cost sources returned for correction", async () => {
  await checkWeekStays("source-in-review-to-draft", "in_review", "draft");
});
