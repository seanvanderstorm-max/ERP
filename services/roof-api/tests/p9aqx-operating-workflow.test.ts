import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AQX Record week comparison \u00b7 Time to submit an estimate", async () => {
  await checkRecordWeeks("estimate-draft-to-in-review", "draft", "in_review");
});
