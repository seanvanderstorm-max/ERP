import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABC Period record review \u00b7 Cost changes awaiting review", async () => {
  await checkPeriodRecords("change-in-review-open", "in_review", null);
});
