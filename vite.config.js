import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(({mode})=>{
  const target=process.env.ROOF_API_PROXY??loadEnv(mode,process.cwd(),'ROOF_').ROOF_API_PROXY;
  let proxy;
  if(target){const url=new URL(target);if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('ROOF_API_PROXY must be an explicit loopback HTTP origin');proxy=Object.fromEntries(['/auth','/v1','/health','/ready'].map(path=>[path,{target:url.origin,changeOrigin:false}]));}
  return {plugins:[react()],build:{sourcemap:false},server:{proxy},preview:{proxy}};
});
