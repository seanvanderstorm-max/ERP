import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JU Unrecovered takeoff failures", async () => {
  await checkBaseline("takeoff-failed-open", {"from": "failed", "to": null, "title": "Unrecovered takeoff failures"});
});
