import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9XZ Period record review \u00b7 Estimates waiting for pricing approval", async () => {
  await checkPeriodRecords("estimate-in-review-open", "in_review", null);
});
