import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AQY Record week comparison \u00b7 Time to approve a submitted estimate", async () => {
  await checkRecordWeeks("estimate-in-review-to-approved", "in_review", "approved");
});
