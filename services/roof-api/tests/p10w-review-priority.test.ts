import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10W explainable review priority Viewed proposals awaiting a decision", async () => {
  await checkWeeklyWorksheet("delivery-viewed-open", "viewed", null);
});
