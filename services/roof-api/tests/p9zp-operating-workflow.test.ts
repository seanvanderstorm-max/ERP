import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZP Period record review \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkPeriodRecords("case-draft-to-in-review", "draft", "in_review");
});
