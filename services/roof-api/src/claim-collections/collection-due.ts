export function collectionDue(dueDate:string,asOfDate:string){
  const status=dueDate<asOfDate?'overdue':dueDate===asOfDate?'due_today':'upcoming';
  const daysOverdue=status==='overdue'?(Date.parse(asOfDate+'T00:00:00Z')-Date.parse(dueDate+'T00:00:00Z'))/86400000:0;
  return {status,daysOverdue};
}
