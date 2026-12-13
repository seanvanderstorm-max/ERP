import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAF Period record review \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkPeriodRecords("progress-in-review-to-draft", "in_review", "draft");
});
