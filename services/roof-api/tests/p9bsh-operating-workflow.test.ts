import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BSH Matching contributor subtotal \u00b7 Viewed proposals declined", async () => {
  await checkWeeklyWorksheet("delivery-viewed-to-declined", "viewed", "declined", true, true, true, true);
});
