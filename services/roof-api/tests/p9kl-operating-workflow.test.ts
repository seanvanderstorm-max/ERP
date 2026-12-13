import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KL Time to complete an approved supplier remedy", async () => {
  await checkBaseline("case-accepted-to-resolved", {"from": "accepted", "to": "resolved", "title": "Time to complete an approved supplier remedy"});
});
