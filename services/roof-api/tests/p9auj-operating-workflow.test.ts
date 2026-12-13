import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUJ Record week comparison \u00b7 Time to submit an invoice match", async () => {
  await checkRecordWeeks("match-draft-to-in-review", "draft", "in_review");
});
