import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UU Target history \u00b7 Viewed proposals declined", async () => {
  await checkTargetHistory("delivery-viewed-to-declined", "viewed", "declined");
});
