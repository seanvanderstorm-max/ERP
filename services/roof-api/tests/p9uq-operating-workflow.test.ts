import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UQ Target history \u00b7 Time to authorize a prepared delivery", async () => {
  await checkTargetHistory("delivery-prepared-to-authorized", "prepared", "authorized");
});
