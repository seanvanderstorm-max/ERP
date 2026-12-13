import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZB Period record review \u00b7 Time to submit a purchase order", async () => {
  await checkPeriodRecords("order-draft-to-in-review", "draft", "in_review");
});
