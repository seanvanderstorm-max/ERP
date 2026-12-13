import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AB explainable review priority Time to produce a reviewable takeoff", async () => {
  await checkWeeklyWorksheet("takeoff-intake-to-review-ready", "intake", "review_ready");
});
