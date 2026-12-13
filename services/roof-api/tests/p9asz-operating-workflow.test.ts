import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASZ Record week comparison \u00b7 Time to submit daily field records", async () => {
  await checkRecordWeeks("field-draft-to-in-review", "draft", "in_review");
});
