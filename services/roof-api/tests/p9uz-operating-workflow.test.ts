import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UZ Target history \u00b7 Contracts awaiting independent acceptance", async () => {
  await checkTargetHistory("contract-recorded-open", "recorded", null);
});
