import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAG Period record review \u00b7 Installed progress awaiting verification", async () => {
  await checkPeriodRecords("progress-in-review-open", "in_review", null);
});
