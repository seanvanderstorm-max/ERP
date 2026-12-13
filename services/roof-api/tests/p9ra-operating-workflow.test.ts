import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RA Time target review \u00b7 Sent proposals awaiting a first response", async () => {
  await checkTimeTarget("delivery-sent-open", "sent", null);
});
