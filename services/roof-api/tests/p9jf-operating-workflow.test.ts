import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JF Time to authorize a prepared delivery", async () => {
  await checkBaseline("delivery-prepared-to-authorized", {"from": "prepared", "to": "authorized", "title": "Time to authorize a prepared delivery"});
});
