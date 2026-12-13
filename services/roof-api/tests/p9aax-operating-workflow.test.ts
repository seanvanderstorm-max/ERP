import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAX Period record review \u00b7 Cost allocations returned for recoding", async () => {
  await checkPeriodRecords("allocation-in-review-to-draft", "in_review", "draft");
});
