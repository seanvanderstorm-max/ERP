import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATM Record week comparison \u00b7 Time to assemble a job closeout", async () => {
  await checkRecordWeeks("closeout-draft-to-in-review", "draft", "in_review");
});
