import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGL Saved worksheet comparison \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeeklyWorksheet("proposal-prepared-to-draft", "prepared", "draft", true);
});
