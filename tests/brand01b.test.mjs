import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {buildStagingFrontend,frontendFiles} from '../backend/release/build-staging-frontend.mjs';
const root=new URL('../',import.meta.url);
const read=p=>fs.readFileSync(new URL(p,root),'utf8');
test('Sideline Diary metadata and all known public-facing shell titles are neutral',()=>{
 const html=read('index.html');assert.match(html,/<title>Sideline Diary<\/title>/);assert.match(html,/href="\.\/assets\/brand\/app-icon\.svg"/);
 for(const file of ['index.html','components/AppShell.js','components/AppHeader.js','components/LoginLanding.js','components/VideoPlayerHero.js','js/translations.js'])assert.doesNotMatch(read(file),/Swallows DataLab|SWALLOWS DATALAB|\.\/logo\.png/);
 assert.match(read('components/AppShell.js'),/id: 'home'[\s\S]*id: 'team'[\s\S]*id: 'stats'[\s\S]*id: 'videos'[\s\S]*id: 'me'/);
 assert.match(read('components/LoginLanding.js'),/registrationEnabled: SUBMISSION_FEATURES_ENABLED/);
});
test('Brand assets are included and exact SVG pin rejects altered artwork',()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'sd-brand-'));
 try {
  for(const file of frontendFiles){const dest=path.join(tmp,file);fs.mkdirSync(path.dirname(dest),{recursive:true});fs.cpSync(new URL(file,root),dest,{recursive:true});}
  const build=buildStagingFrontend(tmp);
  for(const asset of ['horizontal-light.svg','horizontal-dark.svg','app-icon.svg','shell.css'])assert.ok(build.files.includes('assets/brand/'+asset));
  const logo=path.join(tmp,'assets/brand/app-icon.svg');const safe=fs.readFileSync(logo);
  fs.appendFileSync(logo,'<script>alert(1)</script>');assert.throws(()=>buildStagingFrontend(tmp),/Unreviewed brand SVG/);
  fs.writeFileSync(logo,safe);
  fs.appendFileSync(path.join(tmp,'assets/brand/shell.css'),'\n@import "https://example.invalid/style.css";');
  assert.throws(()=>buildStagingFrontend(tmp),/Unsafe brand stylesheet/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});
