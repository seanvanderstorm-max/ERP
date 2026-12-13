import test from 'node:test';
import {checkWeeklyRecordSearch} from './helpers/check-weekly-record-search.js';

test("P9AQN Weekly record search \u00b7 Variance explanations still in preparation", async () => {
  await checkWeeklyRecordSearch("variance-draft-open", "draft", null);
});
