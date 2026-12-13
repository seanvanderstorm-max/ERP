import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAA Period record review \u00b7 Daily reports returned to the field", async () => {
  await checkPeriodRecords("field-in-review-to-draft", "in_review", "draft");
});
