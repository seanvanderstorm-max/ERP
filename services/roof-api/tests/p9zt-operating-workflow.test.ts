import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZT Period record review \u00b7 Discrepancy remedies awaiting approval", async () => {
  await checkPeriodRecords("case-in-review-open", "in_review", null);
});
