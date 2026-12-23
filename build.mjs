import {cp, mkdir, rm, readFile, writeFile} from 'node:fs/promises';
await rm('dist', {recursive:true, force:true});
await mkdir('dist');
for (const path of ['index.html','admin.html','css','js','assets']) await cp(path, `dist/${path}`, {recursive:true});
await cp('public', 'dist', {recursive:true});
console.log('Site estático gerado em dist/.');

const {config} = await import('./js/config.js');
const escape = value => value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const pageTitle = config.name ? config.name+' | Banho e tosa' : 'Banho, tosa e cuidados para pets';
let page = await readFile('dist/index.html','utf8');
page = page.replaceAll('Banho, tosa e cuidados para pets',()=>escape(pageTitle));
if (config.name) page = page.replaceAll('Banho &amp; Tosa',()=>escape(config.name));
if (config.slogan) page = page.replace('name="description" content="Banho, tosa e cuidados para cães e gatos. Consulte a agenda e solicite um horário."',()=> 'name="description" content="'+escape(config.slogan)+'"');
if (/^https:\/\/[^<>"\s]+$/.test(config.siteUrl)) {
  const base = new URL(config.siteUrl);
  const image = config.photos.hero && new URL(config.photos.hero,base);
  const local = {"@context":"https://schema.org","@type":"LocalBusiness",url:base.href,
    name:config.name || undefined,address:config.address || undefined,
    telephone:config.whatsapp ? '+'+config.whatsapp : undefined,image:image?.href || undefined,
    sameAs:config.instagram ? [config.instagram] : undefined};
  const markup = [
    '<link rel="canonical" href="'+escape(base.href)+'">',
    '<meta property="og:url" content="'+escape(base.href)+'">',
    image ? '<meta property="og:image" content="'+escape(image.href)+'">' : '',
    config.name && config.address ? '<script type="application/ld+json">'+JSON.stringify(local).replaceAll('<','\\u003c')+'</script>' : ''
  ].join('\n  ');
  page = page.replace('</head>',()=>markup+'\n</head>');
}
await writeFile('dist/index.html',page);
await rm('dist/assets/README.md',{force:true});
