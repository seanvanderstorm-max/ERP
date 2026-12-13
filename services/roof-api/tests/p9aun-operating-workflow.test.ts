import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUN Record week comparison \u00b7 Time to assemble an accounting handoff", async () => {
  await checkRecordWeeks("package-draft-to-in-review", "draft", "in_review");
});
