import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BVO Records outside contributor search \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeeklyWorksheet("proposal-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
