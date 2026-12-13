import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABQ Period record review \u00b7 Accounting handoffs awaiting acceptance", async () => {
  await checkPeriodRecords("package-in-review-open", "in_review", null);
});
