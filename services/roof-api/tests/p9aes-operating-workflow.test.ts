import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9AES Weekly observations \u00b7 Cost allocations returned for recoding", async () => {
  await checkWeekStays("allocation-in-review-to-draft", "in_review", "draft");
});
