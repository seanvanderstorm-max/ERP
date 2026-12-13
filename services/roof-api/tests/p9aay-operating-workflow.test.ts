import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAY Period record review \u00b7 Cost allocations awaiting approval", async () => {
  await checkPeriodRecords("allocation-in-review-open", "in_review", null);
});
