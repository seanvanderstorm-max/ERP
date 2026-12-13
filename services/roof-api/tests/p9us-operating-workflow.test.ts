import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9US Target history \u00b7 Time to first recorded proposal view", async () => {
  await checkTargetHistory("delivery-sent-to-viewed", "sent", "viewed");
});
