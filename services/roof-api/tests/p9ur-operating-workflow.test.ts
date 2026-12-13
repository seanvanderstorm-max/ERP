import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UR Target history \u00b7 Time from authorization to sending", async () => {
  await checkTargetHistory("delivery-authorized-to-sent", "authorized", "sent");
});
