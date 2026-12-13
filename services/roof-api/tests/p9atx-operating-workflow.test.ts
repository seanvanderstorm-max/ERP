import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATX Record week comparison \u00b7 Time to approve cost coding", async () => {
  await checkRecordWeeks("allocation-in-review-to-accepted", "in_review", "accepted");
});
