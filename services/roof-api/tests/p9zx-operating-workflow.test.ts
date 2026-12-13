import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZX Period record review \u00b7 Crew plans awaiting scheduling approval", async () => {
  await checkPeriodRecords("plan-in-review-open", "in_review", null);
});
