{
const $=i=>document.getElementById(i),app=$('app');
const esc=t=>String(t).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
let own=null,text='',confirm=false,msg='',err='',busy=false;
const api=async(path,body)=>{
 const r=await fetch(path,body&&{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}).catch(()=>{throw Error('ماكو إنترنت. جرب مرة ثانية.')});
 const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(Error(j.message||'صار خلل. جرب مرة ثانية.'),{status:r.status});return j;
};
const load=async()=>{try{own=await api('/api/owner')}catch(e){if(e.status!==401)throw e;own=null}};
const when=t=>new Date(t).toLocaleString('en-GB',{timeZone:'Asia/Baghdad',day:'numeric',month:'numeric',hour:'2-digit',minute:'2-digit'});
function render(){
 $('out').hidden=!own;
 const note=`${err?`<p class="bad" role="alert">${esc(err)}</p>`:''}${msg?`<p class="box" role="status"><b>${esc(msg)}</b></p>`:''}`;
 app.innerHTML=!own?`<h1>دخول صاحب المطعم</h1><form data-f="login" class="box"><label for="code">رمز الدخول</label><input id="code" autocomplete="off" dir="ltr">${note}<button class="go">دخول</button></form>`
 :`<h1>عملاء الوردة</h1><section class="nums box"><p><b>${own.iphone}</b>آيفون</p><p><b>${own.android}</b>أندرويد</p><p><b>${own.week}</b>جديد هالأسبوع</p></section>${note}
 ${confirm?`<div class="box"><p><b>${esc(text)}</b></p><p>ينرسل لكل من حفظ البطاقة، وما ينسحب بعد الإرسال.</p><div class="two"><button class="go" data-a="send">أرسل</button><button data-a="back">رجوع</button></div></div>`
 :`<form data-f="check" class="box"><label for="text">إشعار جديد</label><textarea id="text" maxlength="120">${esc(text)}</textarea><button class="go"${own.sent>=3?' disabled':''}>أرسل للكل</button><p class="mute">انرسل ${own.sent} من 3 بآخر 24 ساعة.${own.waiting?' بعده دا يوصل للباقين.':''}</p></form>`}
 ${own.messages.length?`<h2>اللي انرسل</h2><ul>${own.messages.map(m=>`<li>${esc(m.text)}<time class="mute">${when(m.at)}</time></li>`).join('')}</ul>`:''}`;
}
const run=async f=>{if(busy)return;busy=true;err=msg='';try{await f()}catch(e){err=e.message}busy=false;render()};
const F={login:async()=>{await api('/api/login',{code:$('code').value});await load()},check:()=>{if(!text.trim())throw Error('اكتب الإشعار أول.');confirm=true}};
const A={back:()=>{confirm=false},send:async()=>{confirm=false;await api('/api/send',{text});text='';await load();msg='انرسل الإشعار'}};
document.addEventListener('submit',e=>{e.preventDefault();run(F[e.target.dataset.f])});
document.addEventListener('click',e=>{const a=e.target.dataset?.a;if(a)run(A[a])});
document.addEventListener('input',e=>{if(e.target.id==='text')text=e.target.value});
$('out').addEventListener('click',()=>run(async()=>{await api('/api/logout',{});own=null;text='';confirm=false}));
run(load);
}
