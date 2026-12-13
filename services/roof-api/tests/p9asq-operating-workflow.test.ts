import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASQ Record week comparison \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkRecordWeeks("case-draft-to-in-review", "draft", "in_review");
});
