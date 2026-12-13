import test from 'node:test';
import {checkMovementTotals} from './helpers/check-movement-totals.js';

test("P9AZE Weekly total reconciliation \u00b7 Time to first recorded proposal view", async () => {
  await checkMovementTotals("delivery-sent-to-viewed", "sent", "viewed");
});
