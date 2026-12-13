import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YF Period record review \u00b7 Proposals awaiting a reviewer", async () => {
  await checkPeriodRecords("proposal-in-review-open", "in_review", null);
});
