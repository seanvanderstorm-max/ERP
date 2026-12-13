import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXQ Records outside contributor search \u00b7 Time to submit an installed progress review", async () => {
  await checkWeeklyWorksheet("progress-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
