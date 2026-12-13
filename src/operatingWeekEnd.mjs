export function operatingWeekEnd(day,today){
  if(day!==today)return day;
  const date=new Date(day+'T12:00:00Z');
  date.setUTCDate(date.getUTCDate()-1);
  return date.toISOString().slice(0,10);
}
