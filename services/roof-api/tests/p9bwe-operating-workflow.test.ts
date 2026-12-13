import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BWE Records outside contributor search \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeeklyWorksheet("delivery-viewed-open", "viewed", null, true, true, true, true, true);
});
