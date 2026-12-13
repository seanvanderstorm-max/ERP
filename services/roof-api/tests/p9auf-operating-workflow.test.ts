import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUF Record week comparison \u00b7 Time to clear a variance explanation", async () => {
  await checkRecordWeeks("variance-in-review-to-accepted", "in_review", "accepted");
});
