import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATE Record week comparison \u00b7 Time to submit an installed progress review", async () => {
  await checkRecordWeeks("progress-draft-to-in-review", "draft", "in_review");
});
