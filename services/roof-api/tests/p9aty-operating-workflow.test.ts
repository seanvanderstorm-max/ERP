import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATY Record week comparison \u00b7 Cost allocations returned for recoding", async () => {
  await checkRecordWeeks("allocation-in-review-to-draft", "in_review", "draft");
});
