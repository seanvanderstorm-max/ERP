import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAT Period record review \u00b7 Job-cost sources waiting for verification", async () => {
  await checkPeriodRecords("source-in-review-open", "in_review", null);
});
