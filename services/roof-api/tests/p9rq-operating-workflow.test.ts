import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RQ Time target review \u00b7 Time to record successful supplier dispatch", async () => {
  await checkTimeTarget("issue-processing-to-sent", "processing", "sent");
});
