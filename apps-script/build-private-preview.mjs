import {readFile, writeFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {galeria} from '../js/data/galeria.js';

const read = path => readFile(path,'utf8');
const dataUrl = async (type,path) => 'data:'+type+';base64,'+(await readFile(path)).toString('base64');
const strip = source => source.replace(/^import .*\n/gm,'').replace(/^export /gm,'');
const filenames = ['js/rules.js','js/calendar.js','js/config.js','js/app.js','css/style.css','css/spa.css',
  'assets/pet-spa/icons.svg','index.html'];
const [rules,calendar,config,app,baseCss,themeCss,icons,page] = await Promise.all(filenames.map(read));
const [hero,care,dmSans,fraunces] = await Promise.all([
  dataUrl('image/webp','assets/pet-spa/hero-pets.webp'), dataUrl('image/webp','assets/pet-spa/bath-care.webp'),
  dataUrl('font/woff2','assets/pet-spa/dm-sans.woff2'), dataUrl('font/woff2','assets/pet-spa/fraunces.woff2')
]);
const css=baseCss+'\n'+themeCss.replace('../assets/pet-spa/dm-sans.woff2',()=>dmSans)
  .replace('../assets/pet-spa/fraunces.woff2',()=>fraunces);
const transport=`
function api(action,data={}) {
  return new Promise((resolve,reject)=>{
    google.script.run.withSuccessHandler(result=>{
      if(result?.ok) resolve(result);
      else reject(new Error('Não foi possível consultar a agenda privada.'));
    }).withFailureHandler(error=>reject(new Error(error?.message || 'Falha ao conectar à agenda.')))
      .privatePreviewCall(action,data);
  });
}
const readAvailability = month => api('availability',{month});
`;
const galleryPhotos=await Promise.all(galeria.map(async pet=>{
  const extension=extname(pet.imagem).slice(1).toLowerCase();
  return {...pet,imagem:await dataUrl('image/'+(extension==='jpg'?'jpeg':extension),'public'+pet.imagem)};
}));
const galleryData='const galeria = '+JSON.stringify(galleryPhotos).replaceAll('<','\\u003c')+';';
const code=[rules,calendar,galleryData,config.replace('export const homologation = false;','export const homologation = true;'),
  transport,app.replaceAll('assets/pet-spa/icons.svg#','#')].map(strip).join('\n');
const full=page.replace('<link rel="stylesheet" href="css/style.css">',()=>'<style>'+css+'</style>')
  .replace('<link rel="stylesheet" href="css/spa.css">','')
  .replace('<script type="module" src="js/app.js"></script>','')
  .replace('<body class="pet-spa">',()=>'<body class="pet-spa">'+icons.replace('<svg ','<svg width="0" height="0" style="position:absolute" aria-hidden="true" '))
  .replaceAll('assets/pet-spa/icons.svg#','#')
  .replace('assets/pet-spa/hero-pets.webp',()=>hero)
  .replace('assets/pet-spa/bath-care.webp',()=>care)
  .replace('</body>',()=>'<script>'+code+'</script>\n</body>');
await writeFile('.setup/PrivateSite.html',full);
