import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAW Period record review \u00b7 Time to approve cost coding", async () => {
  await checkPeriodRecords("allocation-in-review-to-accepted", "in_review", "accepted");
});
