import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASR Record week comparison \u00b7 Time to approve a discrepancy remedy", async () => {
  await checkRecordWeeks("case-in-review-to-accepted", "in_review", "accepted");
});
