import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXC Records outside contributor search \u00b7 Time to submit a supplier discrepancy", async () => {
  await checkWeeklyWorksheet("case-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
