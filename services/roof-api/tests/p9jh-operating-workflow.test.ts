import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JH Time to first recorded proposal view", async () => {
  await checkBaseline("delivery-sent-to-viewed", {"from": "sent", "to": "viewed", "title": "Time to first recorded proposal view"});
});
