import {indexLegalDocuments,readingLanguage} from '../js/legalDocuments.js';
export const LegalDocumentReader={
 name:'LegalDocumentReader',
 props:{notice:{type:Object,default:null},currentLang:{type:String,default:'en'}},
 setup(props){
  const docs=Vue.computed(()=>indexLegalDocuments(props.notice)),language=Vue.ref(readingLanguage(props.currentLang)),selected=Vue.ref('');
  const active=Vue.computed(()=>docs.value?.find(d=>d.id===selected.value)||null);
  Vue.watch(()=>props.currentLang,v=>{language.value=readingLanguage(v);});
  Vue.watch([()=>props.notice?.version,()=>props.notice?.digest,()=>props.notice?.text],()=>{selected.value='';},{flush:'sync'});
  const open=id=>{selected.value=selected.value===id?'':id;};
  return {docs,language,selected,active,open};
 },
 template:`
 <section class="space-y-3" aria-label="Legal documents">
  <template v-if="docs">
   <div class="flex flex-wrap items-center justify-between gap-2"><p class="text-xs sdl-muted">Legal documents / 法律文件 · {{notice.version}}</p><div class="flex gap-1" role="group" aria-label="Document language"><button type="button" lang="en" @click="language='en'" :aria-pressed="language==='en'" class="sdl-secondary min-h-11 px-3 py-2 text-xs">English</button><button type="button" lang="zh-Hant" @click="language='zh'" :aria-pressed="language==='zh'" class="sdl-secondary min-h-11 px-3 py-2 text-xs">繁體中文</button></div></div>
   <div class="grid gap-2 sm:grid-cols-2"><button v-for="d in docs" :key="d.id" type="button" :aria-expanded="selected===d.id" @click="open(d.id)" class="sdl-panel flex min-h-14 w-full items-center justify-between gap-2 rounded-lg border border-slate-600 p-3 text-left text-sm"><span class="min-w-0"><span class="block font-semibold" :lang="language==='en'?'en':'zh-Hant'">{{language==='en'?d.enTitle:d.zhTitle}}</span><small class="block sdl-muted">{{language==='en'?d.zhTitle:d.enTitle}}</small></span><span aria-hidden="true">{{selected===d.id?'−':'+'}}</span></button></div>
   <article v-if="active" class="sdl-panel space-y-2 rounded-xl border border-slate-600 p-3" aria-label="Selected legal document"><h4 class="font-bold" :lang="language==='en'?'en':'zh-Hant'">{{language==='en'?active.enTitle:active.zhTitle}}</h4><div :key="selected+':'+language" tabindex="0" role="region" aria-label="Document text" :lang="language==='en'?'en':'zh-Hant'" class="max-h-96 overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed">{{active[language]}}</div><button type="button" @click="selected=''" class="sdl-secondary min-h-11 px-3 py-2 text-sm">Close document / 關閉文件</button></article>
  </template>
  <p v-else role="status" class="text-sm text-amber-300">The current legal documents are not ready for review. Please refresh or contact your Team Manager. / 法律文件暫未可供閱覽，請重新整理或聯絡領隊。</p>
 </section>`
};