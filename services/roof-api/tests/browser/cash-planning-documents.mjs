export async function documentField(form,field,source){
  if(field.type!=='document'||!source?.documentId)return false;
  const jobs=form.getByRole('combobox',{name:'Supporting job',exact:true});
  if(await jobs.count())await jobs.selectOption(source.jobId);
  await form.getByRole('combobox',{name:'Supporting document',exact:true}).selectOption(source.documentId);
  await form.getByRole('combobox',{name:'Document version',exact:true}).selectOption(source.versionId);
  return true;
}
