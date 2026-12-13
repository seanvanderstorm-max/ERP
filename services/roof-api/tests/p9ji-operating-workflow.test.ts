import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JI Time from proposal view to signature", async () => {
  await checkBaseline("delivery-viewed-to-executed", {"from": "viewed", "to": "executed", "title": "Time from proposal view to signature"});
});
