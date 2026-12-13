import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAP Period record review \u00b7 Closeouts awaiting independent review", async () => {
  await checkPeriodRecords("closeout-in-review-open", "in_review", null);
});
