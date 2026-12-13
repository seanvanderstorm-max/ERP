import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUO Record week comparison \u00b7 Time to accept an accounting handoff", async () => {
  await checkRecordWeeks("package-in-review-to-accepted", "in_review", "accepted");
});
