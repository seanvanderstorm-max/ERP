import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAC Period record review \u00b7 Daily field reports awaiting supervisor review", async () => {
  await checkPeriodRecords("field-in-review-open", "in_review", null);
});
