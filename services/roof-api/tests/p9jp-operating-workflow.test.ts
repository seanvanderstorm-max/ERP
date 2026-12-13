import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JP Accepted contracts awaiting job creation", async () => {
  await checkBaseline("contract-accepted-open", {"from": "accepted", "to": null, "title": "Accepted contracts awaiting job creation"});
});
