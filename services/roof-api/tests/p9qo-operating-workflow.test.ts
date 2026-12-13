import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QO Time target review \u00b7 Prepared proposals reopened for revision", async () => {
  await checkTimeTarget("proposal-prepared-to-draft", "prepared", "draft");
});
