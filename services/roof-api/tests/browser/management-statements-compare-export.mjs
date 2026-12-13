export async function checkComparativeDownload(harness,phase,verify){
  async function login(name,options={}){
    const user=await harness.login('historical-comparison-'+name,{...options,open:false});
    await user.page.getByRole('navigation',{name:'Main navigation',exact:true}).getByRole('button',{name:'Comparative statements',exact:true}).click();
    await user.page.getByRole('heading',{name:'Comparative statements',level:1,exact:true}).waitFor();
    return user;
  }
  await verify({...harness,phase,login});
}
