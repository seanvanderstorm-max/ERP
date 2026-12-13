import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAV Period record review \u00b7 Time to submit a job-cost allocation", async () => {
  await checkPeriodRecords("allocation-draft-to-in-review", "draft", "in_review");
});
