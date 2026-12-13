import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JZ Time to queue an authorized supplier order", async () => {
  await checkBaseline("issue-authorized-to-queued", {"from": "authorized", "to": "queued", "title": "Time to queue an authorized supplier order"});
});
