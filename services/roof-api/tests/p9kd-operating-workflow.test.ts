import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KD Issued orders awaiting acknowledgement", async () => {
  await checkBaseline("issue-sent-open", {"from": "sent", "to": null, "title": "Issued orders awaiting acknowledgement"});
});
