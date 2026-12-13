import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATT Record week comparison \u00b7 Job-cost sources returned for correction", async () => {
  await checkRecordWeeks("source-in-review-to-draft", "in_review", "draft");
});
