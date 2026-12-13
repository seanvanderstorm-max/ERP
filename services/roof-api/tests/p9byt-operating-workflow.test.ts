import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYT Records outside contributor search \u00b7 Cost variances awaiting reviewer action", async () => {
  await checkWeeklyWorksheet("variance-in-review-open", "in_review", null, true, true, true, true, true);
});
