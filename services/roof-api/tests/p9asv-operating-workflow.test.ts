import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASV Record week comparison \u00b7 Time to submit a crew plan", async () => {
  await checkRecordWeeks("plan-draft-to-in-review", "draft", "in_review");
});
