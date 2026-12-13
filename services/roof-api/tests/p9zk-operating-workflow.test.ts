import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZK Period record review \u00b7 Time to submit a material receipt", async () => {
  await checkPeriodRecords("receipt-draft-to-in-review", "draft", "in_review");
});
