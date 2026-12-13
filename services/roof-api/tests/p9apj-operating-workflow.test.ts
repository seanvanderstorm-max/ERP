import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APJ Weekly record search \u00b7 Time to submit an installed progress review", async () => {
  await checkWeeklyRecordSearch("progress-draft-to-in-review", "draft", "in_review");
});
