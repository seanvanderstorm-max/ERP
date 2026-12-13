import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BTX Matching contributor subtotal \u00b7 Progress reviews returned for measurement corrections", async () => {
  await checkWeeklyWorksheet("progress-in-review-to-draft", "in_review", "draft", true, true, true, true);
});
