import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUK Record week comparison \u00b7 Time to approve a supplier invoice match", async () => {
  await checkRecordWeeks("match-in-review-to-accepted", "in_review", "accepted");
});
