import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RT Time target review \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkTimeTarget("issue-sent-open", "sent", null);
});
