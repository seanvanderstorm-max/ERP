import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AF explainable review priority Unrecovered takeoff failures", async () => {
  await checkWeeklyWorksheet("takeoff-failed-open", "failed", null);
});
