import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BWV Records outside contributor search \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkWeeklyWorksheet("issue-uncertain-open", "uncertain", null, true, true, true, true, true);
});
