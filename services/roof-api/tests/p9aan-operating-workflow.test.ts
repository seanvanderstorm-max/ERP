import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAN Period record review \u00b7 Closeout packets returned for missing support", async () => {
  await checkPeriodRecords("closeout-in-review-to-draft", "in_review", "draft");
});
