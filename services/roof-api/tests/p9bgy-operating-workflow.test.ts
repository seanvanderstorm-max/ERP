import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGY Saved worksheet comparison \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeeklyWorksheet("delivery-viewed-open", "viewed", null, true);
});
