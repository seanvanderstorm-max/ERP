import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABF Period record review \u00b7 Variance explanations returned to the preparer", async () => {
  await checkPeriodRecords("variance-in-review-to-draft", "in_review", "draft");
});
