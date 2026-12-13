import test from 'node:test';
import {checkWeekStays} from './helpers/check-week-stays.js';

test("P9ABZ Weekly observations \u00b7 Prepared proposals reopened for revision", async () => {
  await checkWeekStays("proposal-prepared-to-draft", "prepared", "draft");
});
