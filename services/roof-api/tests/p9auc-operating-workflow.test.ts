import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUC Record week comparison \u00b7 Cost changes returned for clarification", async () => {
  await checkRecordWeeks("change-in-review-to-draft", "in_review", "draft");
});
