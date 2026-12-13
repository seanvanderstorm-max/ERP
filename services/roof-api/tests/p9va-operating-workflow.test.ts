import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VA Target history \u00b7 Accepted contracts awaiting job creation", async () => {
  await checkTargetHistory("contract-accepted-open", "accepted", null);
});
