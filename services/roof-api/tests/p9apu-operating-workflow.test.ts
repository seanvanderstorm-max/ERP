import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APU Weekly record search \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeeklyRecordSearch("closeout-draft-open", "draft", null);
});
