import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATO Record week comparison \u00b7 Closeout packets returned for missing support", async () => {
  await checkRecordWeeks("closeout-in-review-to-draft", "in_review", "draft");
});
