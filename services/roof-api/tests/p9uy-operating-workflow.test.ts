import test from 'node:test';
import {checkTargetHistory} from './helpers/check-target-history.js';

test("P9UY Target history \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkTargetHistory("contract-accepted-to-converted", "accepted", "converted");
});
