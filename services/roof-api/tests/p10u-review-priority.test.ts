import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10U explainable review priority Viewed proposals declined", async () => {
  await checkWeeklyWorksheet("delivery-viewed-to-declined", "viewed", "declined");
});
