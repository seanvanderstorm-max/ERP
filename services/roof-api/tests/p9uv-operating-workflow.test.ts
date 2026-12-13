import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UV Target history \u00b7 Sent proposals awaiting a first response", async () => {
  await checkTargetHistory("delivery-sent-open", "sent", null);
});
