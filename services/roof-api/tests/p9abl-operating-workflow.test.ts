import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABL Period record review \u00b7 Invoice matches awaiting review", async () => {
  await checkPeriodRecords("match-in-review-open", "in_review", null);
});
