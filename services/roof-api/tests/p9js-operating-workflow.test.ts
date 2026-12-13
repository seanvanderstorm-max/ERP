import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JS Takeoff processing failures after intake", async () => {
  await checkBaseline("takeoff-intake-to-failed", {"from": "intake", "to": "failed", "title": "Takeoff processing failures after intake"});
});
