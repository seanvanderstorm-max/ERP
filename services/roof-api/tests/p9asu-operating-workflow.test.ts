import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASU Record week comparison \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkRecordWeeks("case-in-review-open", "in_review", null);
});
