import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APN Weekly record search \u00b7 Time to submit punch item evidence", async () => {
  await checkWeeklyRecordSearch("punch-draft-to-in-review", "draft", "in_review");
});
