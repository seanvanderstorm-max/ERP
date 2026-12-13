import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9ANH Weekly record search \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeeklyRecordSearch("proposal-draft-to-in-review", "draft", "in_review");
});
