import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABE Period record review \u00b7 Time to clear a variance explanation", async () => {
  await checkPeriodRecords("variance-in-review-to-accepted", "in_review", "accepted");
});
