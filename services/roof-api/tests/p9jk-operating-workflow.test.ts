import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JK Sent proposals awaiting a first response", async () => {
  await checkBaseline("delivery-sent-open", {"from": "sent", "to": null, "title": "Sent proposals awaiting a first response"});
});
