import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VK Target history \u00b7 Time to queue an authorized supplier order", async () => {
  await checkTargetHistory("issue-authorized-to-queued", "authorized", "queued");
});
