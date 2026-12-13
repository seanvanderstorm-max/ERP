import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAL Period record review \u00b7 Time to assemble a job closeout", async () => {
  await checkPeriodRecords("closeout-draft-to-in-review", "draft", "in_review");
});
