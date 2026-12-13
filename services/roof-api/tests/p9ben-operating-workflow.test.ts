import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BEN Reconciliation worksheet \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeeklyWorksheet("field-draft-open", "draft", null);
});
