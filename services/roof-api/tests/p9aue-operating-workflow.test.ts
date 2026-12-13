import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUE Record week comparison \u00b7 Time to submit a variance explanation", async () => {
  await checkRecordWeeks("variance-draft-to-in-review", "draft", "in_review");
});
