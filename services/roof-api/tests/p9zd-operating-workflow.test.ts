import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZD Period record review \u00b7 Purchase orders returned for correction", async () => {
  await checkPeriodRecords("order-in-review-to-draft", "in_review", "draft");
});
