import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZE Period record review \u00b7 Purchase orders waiting for review", async () => {
  await checkPeriodRecords("order-in-review-open", "in_review", null);
});
