import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATN Record week comparison \u00b7 Time to accept a job closeout packet", async () => {
  await checkRecordWeeks("closeout-in-review-to-accepted", "in_review", "accepted");
});
