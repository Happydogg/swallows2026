// View-only index for the approved server-returned bundle. No legal text embedded.
export const LEGAL_DOCUMENTS=Object.freeze([
 {id:'SD-LEGAL-001',en:'Terms and Conditions',zh:'使用條款及細則'},
 {id:'SD-LEGAL-002',en:'Privacy Policy and Personal Information Collection Statement',zh:'私隱政策及收集個人資料聲明'},
 {id:'SD-LEGAL-003',en:'Guardian Relationship Declaration',zh:'家長／監護人關係聲明'},
 {id:'SD-LEGAL-004',en:'Media and Statistics Sharing Policy',zh:'媒體及運動數據分享政策'}
].map(Object.freeze));
export const LEGAL_CHECKBOXES=Object.freeze({
 terms:Object.freeze({en:'I accept the Terms of Service.',zh:'我同意使用條款及細則。'}),
 privacy:Object.freeze({en:'I have read and acknowledge the Privacy Policy and Personal Information Collection Statement (PICS).',zh:'我已閱讀並知悉私隱政策及收集個人資料聲明。'}),
 guardian:Object.freeze({en:'I confirm the proposed guardian relationships are correct.',zh:'我確認上述家長／監護人關係正確無誤。'}),
 video:Object.freeze({en:'Allow authorized members of the children’s team within the club shown to privately view and download approved training videos of the children shown that have been explicitly published in their private Clubhouse. I can withdraw this permission under Me → Video Sharing Settings.',zh:'允許所列球會內畫面所列兒童所屬球隊的獲授權成員，私人觀看及下載該等兒童已獲批准並明確發布於其私人 Clubhouse 的訓練影片。我可透過「我的 → 影片分享設定」撤回授權。'})
});
export const readingLanguage=lang=>['zh','zh-Hant','zh-Hans'].includes(lang)?'zh':'en';
// Match the eight top-level headings in the review-only bundle's known layout.
// Any missing/duplicate/unrecognized section, preamble, draft placeholder or
// mismatched language metadata disables the acceptance UI. The backend owns
// publication approval and the exact digest; never recalculate or change it here.
export function indexLegalDocuments(notice){
 const text=notice?.text;
 if(typeof text!=='string'||!text.trim()||text.length>200000||/\[ON APPROVAL\]|［批准後填寫］|\[批准後填寫\]|\[EFFECTIVE DATE\]/i.test(text))return null;
 const lines=text.replace(/\r\n?/g,'\n').split('\n');
 const parts=[];let part=null;
 for(const line of lines){
  if(/^#(?:\s|$)/.test(line)){
   const match=/^# (SD-LEGAL-00[1-4]) \| (.+?)\s*$/.exec(line);if(!match)return null;
   const def=LEGAL_DOCUMENTS.find(d=>d.id===match[1]),lang=def?.en===match[2]?'en':def?.zh===match[2]?'zh':null;
   if(!lang||parts.some(p=>p.id===match[1]&&p.lang===lang))return null;
   part={id:match[1],lang,title:match[2],lines:[]};parts.push(part);
  }else if(part)part.lines.push(line);
  else if(line.trim())return null;
 }
 if(parts.length!==8)return null;
 const result=LEGAL_DOCUMENTS.map(d=>{
  const values={id:d.id,enTitle:d.en,zhTitle:d.zh};
  for(const lang of ['en','zh']){
   const p=parts.find(p=>p.id===d.id&&p.lang===lang);if(!p)return null;
   const body=p.lines.join('\n').trim().replace(/\n---\s*$/,'').trim();
   const first=body.split('\n')[0],meta=lang==='en'?/^\*\*Version 1\.1 • Effective date: .+ • English\*\*$/:/^\*\*版本 1\.1 • 生效日期：.+ • 繁體中文\*\*$/;
   if(!meta.test(first)||!body.slice(first.length).trim())return null;
   values[lang]=body;
  }
  return values;
 });
 return result.some(x=>!x)?null:result;
}
