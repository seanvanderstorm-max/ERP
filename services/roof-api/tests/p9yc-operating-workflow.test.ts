import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YC Period record review \u00b7 Time to clear a proposal for delivery", async () => {
  await checkPeriodRecords("proposal-in-review-to-prepared", "in_review", "prepared");
});
