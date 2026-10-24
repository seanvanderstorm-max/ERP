import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

test('collapsed long evidence histories never evaluate or render their retained payloads',async()=>{
  const {default:LazyDetails}=await import('../src/LazyDetails.mjs');
  let evaluated=0;
  const history=Array.from({length:250},(_,number)=>React.createElement(LazyDetails,{key:number,summary:'View version '+number,className:'card padded'},()=>{
    evaluated++;
    return React.createElement('pre',null,'PRIVATE-RETAINED-EVIDENCE'.repeat(10000));
  }));
  const html=renderToStaticMarkup(React.createElement('section',null,history));
  assert.equal(evaluated,0,'Closed evidence must not execute its content factory');
  assert.equal((html.match(/<summary>/g)??[]).length,250);
  assert.ok(!html.includes('PRIVATE-RETAINED-EVIDENCE'));
  assert.ok(Buffer.byteLength(html)<25000,'History shell must stay below 25 KB for 250 retained versions');
});
