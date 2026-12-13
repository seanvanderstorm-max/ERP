import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JO Contracts awaiting independent acceptance", async () => {
  await checkBaseline("contract-recorded-open", {"from": "recorded", "to": null, "title": "Contracts awaiting independent acceptance"});
});
