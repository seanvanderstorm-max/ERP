import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQS Weekly record search \u00b7 Time to assemble an accounting handoff", async () => {
  await checkWeeklyRecordSearch("package-draft-to-in-review", "draft", "in_review");
});
