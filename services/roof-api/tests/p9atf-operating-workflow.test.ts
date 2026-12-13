import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATF Record week comparison \u00b7 Time to verify installed progress", async () => {
  await checkRecordWeeks("progress-in-review-to-accepted", "in_review", "accepted");
});
