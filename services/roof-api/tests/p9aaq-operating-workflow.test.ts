import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAQ Period record review \u00b7 Time to submit a job-cost source", async () => {
  await checkPeriodRecords("source-draft-to-in-review", "draft", "in_review");
});
