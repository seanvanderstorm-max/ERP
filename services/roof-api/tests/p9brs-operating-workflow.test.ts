import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BRS Matching contributor subtotal \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeeklyWorksheet("estimate-draft-open", "draft", null, true, true, true, true);
});
