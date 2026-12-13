import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// A standalone Vite server has no session API. Keep protected URLs explicit.
function addDemoLanding(server) {
  server.middlewares.use((request, response, next) => {
    if (!['GET', 'HEAD'].includes(request.method) || request.url?.split('?')[0] !== '/') {
      return next();
    }
    response.writeHead(302, { Location: '/demo', 'Cache-Control': 'no-store' });
    response.end();
  });
}

export default defineConfig(({mode})=>{
  const target=process.env.ROOF_API_PROXY??loadEnv(mode,process.cwd(),'ROOF_').ROOF_API_PROXY;
  let proxy;
  if(target){const url=new URL(target);if(url.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('ROOF_API_PROXY must be an explicit loopback HTTP origin');proxy=Object.fromEntries(['/auth','/v1','/health','/ready'].map(path=>[path,{target:url.origin,changeOrigin:false}]));}
  const plugins = [react()];
  if (!proxy) plugins.push({
    name: 'roofus-demo-landing',
    configureServer: addDemoLanding,
    configurePreviewServer: addDemoLanding,
  });
  return {plugins,build:{sourcemap:false},server:{proxy},preview:{proxy}};
});
