import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UX Target history \u00b7 Time to accept a recorded contract", async () => {
  await checkTargetHistory("contract-recorded-to-accepted", "recorded", "accepted");
});
