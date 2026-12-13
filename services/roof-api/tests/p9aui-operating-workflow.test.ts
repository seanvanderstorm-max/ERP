import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9AUI Record week comparison \u00b7 Variance explanations still in preparation", async () => {
  await checkRecordWeeks("variance-draft-open", "draft", null);
});
