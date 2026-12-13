import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VX Target history \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkTargetHistory("case-accepted-open", "accepted", null);
});
