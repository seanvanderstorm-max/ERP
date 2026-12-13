import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10R explainable review priority Time from authorization to sending", async () => {
  await checkWeeklyWorksheet("delivery-authorized-to-sent", "authorized", "sent");
});
