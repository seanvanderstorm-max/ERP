import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAS Period record review \u00b7 Job-cost sources returned for correction", async () => {
  await checkPeriodRecords("source-in-review-to-draft", "in_review", "draft");
});
