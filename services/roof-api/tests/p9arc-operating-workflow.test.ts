import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ARC Record week comparison \u00b7 Time to prepare a proposal for review", async () => {
  await checkRecordWeeks("proposal-draft-to-in-review", "draft", "in_review");
});
