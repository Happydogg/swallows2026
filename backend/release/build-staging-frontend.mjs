// Static allowlisted export only. Never deploys, reads environment secrets or includes backend artifacts.
import fs from 'node:fs';import path from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath,pathToFileURL} from 'node:url';
const brandSvgHashes=Object.freeze({
 'assets/brand/horizontal-light.svg':'09e59f8ee8384a1064b267dc778c538c01131bb647fa5e33da90c08bbc92486c',
 'assets/brand/horizontal-dark.svg':'38934b99d4fc599d2f6b979845d4e8b8fb4b3e349645d53483d3443901a6ec1d',
 'assets/brand/app-icon.svg':'d24f7fcc92059f1f55b6807f1e958ceef98a7ac710ebecd6a23a643438bff523'
});
const brandCss='assets/brand/shell.css';
export const frontendFiles=['index.html','logo.png','components','composables','js','utils','assets/demo-players',...Object.keys(brandSvgHashes),brandCss];
const repo=fileURLToPath(new URL('../../',import.meta.url));
export function buildStagingFrontend(root=repo){
 root=path.resolve(root);
 const config=fs.readFileSync(path.join(root,'js/config.js'),'utf8');
 if(!config.includes("SUPABASE_URL = 'https://wvurolqbjhuckkkjiiiv.supabase.co'")||!config.includes("PRIVATE_MEDIA_WORKER_URL = 'https://sdl-r2-staging-gate.sampson-ho.workers.dev'")||!/SUBMISSION_FEATURES_ENABLED\s*=\s*false/.test(config))throw Error('Staging identity and disabled frontend gate required.');
 const out=path.join(root,'dist-staging');fs.rmSync(out,{recursive:true,force:true});fs.mkdirSync(out);
 const files=[];
 const copy=(relative)=>{const source=path.join(root,relative),stat=fs.lstatSync(source);if(stat.isSymbolicLink())throw Error('Symlinks are not allowed in frontend export');
  if(stat.isDirectory()){for(const entry of fs.readdirSync(source))copy(path.join(relative,entry));return;}
  const normalized=relative.replaceAll(path.sep,'/');
  const isBrandSvg=Object.hasOwn(brandSvgHashes,normalized),isBrandCss=normalized===brandCss;
  if(isBrandSvg && createHash('sha256').update(fs.readFileSync(source)).digest('hex')!==brandSvgHashes[normalized])throw Error('Unreviewed brand SVG');
  if(isBrandCss){const css=fs.readFileSync(source,'utf8');if(/@import\b|url\s*\(|sb_secret_|SUPABASE_SERVICE_ROLE_KEY|-----BEGIN [A-Z ]*PRIVATE KEY-----/i.test(css))throw Error('Unsafe brand stylesheet');}
  if(!isBrandSvg&&!isBrandCss&&!/\.(js|html|png)$/.test(relative) && !(/^assets[\\/]demo-players[\\/]\d{2}\.svg$/.test(relative)) && !(/^assets[\\/]demo-players[\\/](00|07|10|12|2[1-9]|3[0-5]|6[0-5]|99)\.jpg$/.test(relative)))throw Error('Unexpected frontend asset type: '+relative);
  if(/\.(js|html)$/.test(relative)){
   const text=fs.readFileSync(source,'utf8');if(/sb_secret_|SUPABASE_SERVICE_ROLE_KEY|-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text))throw Error('Privileged credential pattern in frontend source');
   for(const match of text.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)){const dependency=path.resolve(path.dirname(source),match[1]);if(!dependency.startsWith(root+path.sep)||!fs.existsSync(dependency))throw Error('Missing or external local ES module');}
  }
  if(/\.jpg$/.test(relative)){const bytes=fs.readFileSync(source);if(bytes.length>1048576||bytes.length<4||bytes[0]!==255||bytes[1]!==216||bytes[bytes.length-2]!==255||bytes[bytes.length-1]!==217)throw Error('Invalid demo JPEG');}
  if(/\.svg$/.test(relative)&&!isBrandSvg){
   const svg=fs.readFileSync(source,'utf8');
   if(!svg.includes('Fictional baseball player avatar')||!svg.includes('>DEMO</text>')||/<script\b|<foreignObject\b|\bon(?:load|error|click)\s*=|(?:href|src)\s*=\s*['"](?:https?:|data:)/i.test(svg))throw Error('Unsafe demo avatar asset');
  }
  fs.mkdirSync(path.dirname(path.join(out,relative)),{recursive:true});fs.copyFileSync(source,path.join(out,relative));files.push(relative.replaceAll(path.sep,'/'));
 };
 for(const file of frontendFiles)copy(file);
 for(const relative of files.filter(f=>f.endsWith('.js'))){
  const target=path.join(out,relative),text=fs.readFileSync(target,'utf8');
  for(const match of text.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g)){
   const dependency=path.resolve(path.dirname(target),match[1]);
   if(!dependency.startsWith(out+path.sep)||!fs.existsSync(dependency))throw Error('ES module was not included in the static export');
  }
 }

 fs.writeFileSync(path.join(out,'_headers'),'/*\n  Cache-Control: no-store\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n  X-Robots-Tag: noindex, nofollow\n');
 // An explicit 404 avoids serving index.html for arbitrary invite/path guesses. Invitations use fragments.
 fs.writeFileSync(path.join(out,'404.html'),'<!doctype html><title>Sideline Diary staging</title><p>Page not found. Open the staging root URL.</p>');
 return {directory:out,files};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){const r=buildStagingFrontend();console.log(`Prepared ${r.files.length} static frontend files. No deployment performed; v2 remains disabled.`);}
