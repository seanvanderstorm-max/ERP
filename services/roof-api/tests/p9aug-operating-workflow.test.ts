import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUG Record week comparison \u00b7 Variance explanations returned to the preparer", async () => {
  await checkRecordWeeks("variance-in-review-to-draft", "in_review", "draft");
});
