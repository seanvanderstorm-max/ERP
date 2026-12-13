export function renderFieldDocument(doc,title,pairs,message=''){
  doc.title=title;doc.documentElement.lang='en';
  const node=(parent,tag,value)=>{const el=doc.createElement(tag);if(value!==undefined)el.textContent=value;parent.appendChild(el);return el;};
  const style=node(doc.head,'style');
  style.textContent='@page{size:letter;margin:.8in}body{max-width:7in;margin:2.5rem auto;padding:0 1rem;color:#1d2627;font:12pt/1.5 Arial,sans-serif}h1{font-size:22pt;line-height:1.2;border-bottom:2px solid #375455;padding-bottom:12pt}dl{display:grid;grid-template-columns:10.5em 1fr;gap:5pt 12pt}dt{font-weight:bold}dd{margin:0}dd,p{overflow-wrap:anywhere}p{margin-top:24pt;white-space:pre-wrap}@media print{body{margin:0;padding:0;max-width:none}}';
  doc.body.replaceChildren();const main=node(doc.body,'main');node(main,'h1',title);
  const fields=node(main,'dl');for(const [name,value] of pairs){node(fields,'dt',name);node(fields,'dd',value);}
  if(message.trim())node(main,'p',message.trim());
}
