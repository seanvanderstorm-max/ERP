import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9APH Weekly record search \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeeklyRecordSearch("field-draft-open", "draft", null);
});
