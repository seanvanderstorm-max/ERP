import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABK Period record review \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkPeriodRecords("match-in-review-to-draft", "in_review", "draft");
});
