import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAK Period record review \u00b7 Punch evidence awaiting a reviewer", async () => {
  await checkPeriodRecords("punch-in-review-open", "in_review", null);
});
