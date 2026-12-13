import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABG Period record review \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkPeriodRecords("variance-in-review-open", "in_review", null);
});
