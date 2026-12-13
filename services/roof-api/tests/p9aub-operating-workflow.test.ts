import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUB Record week comparison \u00b7 Time to approve a cost change", async () => {
  await checkRecordWeeks("change-in-review-to-accepted", "in_review", "accepted");
});
