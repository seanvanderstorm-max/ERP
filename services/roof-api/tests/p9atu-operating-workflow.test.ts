import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATU Record week comparison \u00b7 Job-cost sources waiting for verification", async () => {
  await checkRecordWeeks("source-in-review-open", "in_review", null);
});
