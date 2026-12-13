import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9MT Weekly comparison \u00b7 Prepared proposals reopened for revision", async () => {
  await checkOperatingWeeks("proposal-prepared-to-draft", "prepared", "draft");
});
