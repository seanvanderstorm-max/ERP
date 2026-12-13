import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JG Time from authorization to sending", async () => {
  await checkBaseline("delivery-authorized-to-sent", {"from": "authorized", "to": "sent", "title": "Time from authorization to sending"});
});
