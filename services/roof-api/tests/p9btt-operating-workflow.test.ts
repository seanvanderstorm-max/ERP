import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BTT Matching contributor subtotal \u00b7 Daily field reports awaiting submission", async () => {
  await checkWeeklyWorksheet("field-draft-open", "draft", null, true, true, true, true);
});
