import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VO Target history \u00b7 Issued orders awaiting acknowledgement", async () => {
  await checkTargetHistory("issue-sent-open", "sent", null);
});
