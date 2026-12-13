import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUA Record week comparison \u00b7 Time to submit a cost change", async () => {
  await checkRecordWeeks("change-draft-to-in-review", "draft", "in_review");
});
