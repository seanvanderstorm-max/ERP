import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATW Record week comparison \u00b7 Time to submit a job-cost allocation", async () => {
  await checkRecordWeeks("allocation-draft-to-in-review", "draft", "in_review");
});
