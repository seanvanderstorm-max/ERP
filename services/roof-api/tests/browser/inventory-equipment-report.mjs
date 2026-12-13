export async function equipmentReport(page,type){
  const panel=page.getByRole('region',{name:'Equipment reports',exact:true});
  const toggle=panel.getByRole('button',{name:'Equipment reports',exact:true});
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
  await panel.getByRole('combobox',{name:/^Equipment report/}).selectOption(type);
  return async ({at,cutoff,equipment})=>{
    if(equipment)await panel.getByRole('combobox',{name:/^Report equipment/}).selectOption(equipment.recordId);
    if(at)await panel.getByLabel('Report time with UTC offset',{exact:true}).fill(at);
    if(cutoff)await panel.getByLabel('Equipment report cutoff',{exact:true}).fill(cutoff);
    await panel.getByRole('button',{name:'View equipment report',exact:true}).click();
    return panel;
  };
}
