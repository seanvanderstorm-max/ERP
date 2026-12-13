import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASW Record week comparison \u00b7 Time to approve a crew plan", async () => {
  await checkRecordWeeks("plan-in-review-to-approved", "in_review", "approved");
});
