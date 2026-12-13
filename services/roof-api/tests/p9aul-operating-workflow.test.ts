import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUL Record week comparison \u00b7 Invoice matches returned for reconciliation", async () => {
  await checkRecordWeeks("match-in-review-to-draft", "in_review", "draft");
});
