import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUP Record week comparison \u00b7 Accounting handoffs returned for correction", async () => {
  await checkRecordWeeks("package-in-review-to-draft", "in_review", "draft");
});
