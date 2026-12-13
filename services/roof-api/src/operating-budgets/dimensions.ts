import {bad,code,conflict,type Env,type V} from './model.js';
export function editable(env:Env){
  if(env.book.state!=='draft')return conflict('The budget baseline is frozen. Return the submission or create a scenario on an approved budget.');
}
export function unique(rows:V[],key:string,value:string){
  if(rows.some(row=>row[key]===value))return conflict('That code or branch is already in this budget.');
}
export function dimensions(env:Env,d:V){
  const branch=d.branch??null,department=d.department==null?null:code(d.department);
  if(branch!==null&&!env.book.branches.some((b:V)=>b.id===branch))return bad('Choose a registered branch in this budget.');
  if(department!==null&&!env.book.departments.some((dep:V)=>dep.code===department))return bad('Choose a department in this budget.');
  return {branch,department};
}
export function inCalendar(env:Env,v:unknown):string{
  if(typeof v!=='string'||!env.book.months.includes(v))return bad('Choose a month in this fiscal budget.');
  return v;
}
