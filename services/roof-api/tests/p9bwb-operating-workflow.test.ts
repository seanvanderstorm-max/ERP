import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BWB Records outside contributor search \u00b7 Time from proposal view to signature", async () => {
  await checkWeeklyWorksheet("delivery-viewed-to-executed", "viewed", "executed", true, true, true, true, true);
});
