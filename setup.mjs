import {readFile, mkdir, writeFile, copyFile} from 'node:fs/promises';
import {randomBytes, scryptSync} from 'node:crypto';

if (process.argv[2] === 'credentials') {
  const password = randomBytes(24).toString('base64url');
  const salt = randomBytes(16);
  const hash = scryptSync(password,salt,64,{N:131072,r:8,p:1,maxmem:256*1024*1024});
  console.log('Senha para guardar em um gerenciador:',password);
  console.log('ADMIN_PASSWORD_HASH='+salt.toString('hex')+':'+hash.toString('hex'));
  console.log('GATEWAY_SECRET='+randomBytes(32).toString('base64url'));
} else {
  const [rules, layout, gas, html, css, admin, icons] = await Promise.all(
    ['js/rules.js','apps-script/layout.mjs','apps-script/Code.gs','admin.html','css/style.css','js/admin.js','assets/pet-spa/icons.svg'].map(path => readFile(path,'utf8'))
  );
  await mkdir('.setup',{recursive:true});
  await writeFile('.setup/Code.gs',[rules,layout].join('\n').replace(/^export /gm,'')+'\n'+gas);
  const localAdmin = admin.replace(/^import .*\n/gm,'');
  await writeFile('.setup/Admin.html',html.replace('<link rel="stylesheet" href="/css/style.css">',()=>'<style>'+css+'</style>')
    .replace('<body class="admin-body">',()=>'<body class="admin-body">'+icons.replace('<svg ','<svg class="admin-icons" width="0" height="0" aria-hidden="true" '))
    .replaceAll('/assets/pet-spa/icons.svg#','#')
    .replace('<script type="module" src="/js/admin.js"></script>', ()=>'<script>'+rules.replace(/^export /gm,'')+'\n'+localAdmin+'</script>'));
  await copyFile('apps-script/appsscript.json','.setup/appsscript.json');
  if (process.argv[2]==='private-preview') {
    await copyFile('apps-script/PrivatePreview.gs','.setup/PrivatePreview.gs');
    await import('./apps-script/build-private-preview.mjs');
  }
  console.log('Arquivos para o Apps Script gerados em .setup/.');
}
