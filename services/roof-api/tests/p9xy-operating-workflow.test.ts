import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9XY Period record review \u00b7 Estimate reviews returned for changes", async () => {
  await checkPeriodRecords("estimate-in-review-to-draft", "in_review", "draft");
});
