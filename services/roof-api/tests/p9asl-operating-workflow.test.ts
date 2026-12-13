import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASL Record week comparison \u00b7 Time to submit a material receipt", async () => {
  await checkRecordWeeks("receipt-draft-to-in-review", "draft", "in_review");
});
