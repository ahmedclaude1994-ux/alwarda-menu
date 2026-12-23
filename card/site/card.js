{
const $=i=>document.getElementById(i),KEY='warda-card';
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1),android=/Android/.test(navigator.userAgent);
const api=async(path,body)=>{
 const r=await fetch(path,body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).catch(()=>{throw Error('ماكو إنترنت. جرب مرة ثانية.')});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Error(j.message||'صار خلل. جرب مرة ثانية.');return j;
};
const saved=()=>{try{return localStorage.getItem(KEY)}catch{return null}};
api('/api/wallets').then(w=>{
 $('apple').hidden=!w.apple||android;$('google').hidden=!w.google||ios;
 if($('apple').hidden&&$('google').hidden)$('err').textContent='حفظ البطاقة بعده ما مفعل لهذا الموبايل.';
}).catch(e=>$('err').textContent=e.message);
for(const wallet of['apple','google'])$(wallet).addEventListener('click',async e=>{
 e.target.disabled=true;$('err').textContent='';
 try{const r=await api('/api/save',{wallet,id:saved()});try{localStorage.setItem(KEY,r.id)}catch{}location.href=r.url}catch(x){$('err').textContent=x.message}
 e.target.disabled=false;
});
}
