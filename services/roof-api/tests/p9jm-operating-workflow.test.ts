import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JM Time to accept a recorded contract", async () => {
  await checkBaseline("contract-recorded-to-accepted", {"from": "recorded", "to": "accepted", "title": "Time to accept a recorded contract"});
});
