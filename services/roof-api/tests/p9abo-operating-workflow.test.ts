import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABO Period record review \u00b7 Accounting handoffs returned for correction", async () => {
  await checkPeriodRecords("package-in-review-to-draft", "in_review", "draft");
});
