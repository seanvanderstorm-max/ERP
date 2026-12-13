import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATR Record week comparison \u00b7 Time to submit a job-cost source", async () => {
  await checkRecordWeeks("source-draft-to-in-review", "draft", "in_review");
});
