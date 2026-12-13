import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVR Records outside contributor search \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeeklyWorksheet("proposal-prepared-to-draft", "prepared", "draft", true, true, true, true, true);
});
