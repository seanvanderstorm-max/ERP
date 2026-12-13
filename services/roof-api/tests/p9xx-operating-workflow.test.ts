import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9XX Period record review \u00b7 Time to approve a submitted estimate", async () => {
  await checkPeriodRecords("estimate-in-review-to-approved", "in_review", "approved");
});
