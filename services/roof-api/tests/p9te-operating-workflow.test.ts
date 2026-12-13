import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TE Time target review \u00b7 Job-cost evidence awaiting submission", async () => {
  await checkTimeTarget("source-draft-open", "draft", null);
});
