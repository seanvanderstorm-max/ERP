import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYQ Records outside contributor search \u00b7 Time to submit a variance explanation", async () => {
  await checkWeeklyWorksheet("variance-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
