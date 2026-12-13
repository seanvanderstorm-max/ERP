import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAJ Period record review \u00b7 Punch evidence returned for correction", async () => {
  await checkPeriodRecords("punch-in-review-to-draft", "in_review", "draft");
});
