import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9VW Target history \u00b7 Time to complete an approved supplier remedy", async () => {
  await checkTargetHistory("case-accepted-to-resolved", "accepted", "resolved");
});
