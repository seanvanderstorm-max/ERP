import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveInspectionTime,inspectionLocalTime} from '../src/lib/inspection-time.mjs';
test('inspection schedule converts Texas local time using the selected IANA zone',()=>{
 assert.equal(resolveInspectionTime('2026-10-20T10:00','America/Chicago'),'2026-10-20T15:00:00.000Z');
 assert.equal(resolveInspectionTime('2026-01-20T10:00','America/Chicago'),'2026-01-20T16:00:00.000Z');
 assert.equal(resolveInspectionTime('2026-10-20T10:00','America/Denver'),'2026-10-20T16:00:00.000Z');
 assert.equal(inspectionLocalTime('2026-10-20T15:00:00Z','America/Chicago'),'2026-10-20T10:00');
});
test('nonexistent and repeated local times require correction or explicit occurrence',()=>{
 assert.throws(()=>resolveInspectionTime('2026-03-08T02:30','America/Chicago'),/does not exist/);
 assert.throws(()=>resolveInspectionTime('2026-11-01T01:30','America/Chicago'),/occurs twice/);
 assert.equal(resolveInspectionTime('2026-11-01T01:30','America/Chicago','earlier'),'2026-11-01T06:30:00.000Z');
 assert.equal(resolveInspectionTime('2026-11-01T01:30','America/Chicago','later'),'2026-11-01T07:30:00.000Z');
 for(const input of ['2026-02-30T10:00','2026-13-01T10:00','2026-10-20T25:00','bad'])assert.throws(()=>resolveInspectionTime(input,'America/Chicago'));
 assert.throws(()=>resolveInspectionTime('2026-10-20T10:00','invalid/zone'));
});
import {editableInterval,resolveEditedTime} from '../src/lib/inspection-time.mjs';
test('crew and field edits retain both occurrences and precision of a saved attendance interval',()=>{
 const zone='America/Chicago',original={start:'2026-11-01T06:30:38.007Z',end:'2026-11-01T07:30:44.123Z'};
 const r=editableInterval(original,zone);
 assert.equal(r.start,r.end);assert.equal(r.startOccurrence,'earlier');assert.equal(r.endOccurrence,'later');
 for(const k of ['start','end'])assert.equal(resolveEditedTime(r[k],zone,r[k+'Occurrence'],original[k]),original[k]);
 assert.equal(resolveEditedTime(r.end,zone,'earlier',original.end),'2026-11-01T06:30:00.000Z');
 assert.throws(()=>resolveEditedTime(r.end,zone,'',undefined),/occurs twice/);
 assert.equal(editableInterval({start:original.start,end:null},zone).end,'');
});
