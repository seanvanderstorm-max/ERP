import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RR Time target review \u00b7 Time from supplier dispatch attempt to acknowledgement", async () => {
  await checkTimeTarget("issue-processing-to-acknowledged", "processing", "acknowledged");
});
