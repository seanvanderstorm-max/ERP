import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AQZ Record week comparison \u00b7 Estimate reviews returned for changes", async () => {
  await checkRecordWeeks("estimate-in-review-to-draft", "in_review", "draft");
});
