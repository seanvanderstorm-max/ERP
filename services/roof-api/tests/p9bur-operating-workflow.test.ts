import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BUR Matching contributor subtotal \u00b7 Time to submit a cost change", async () => {
  await checkWeeklyWorksheet("change-draft-to-in-review", "draft", "in_review", true, true, true, true);
});
