import {host,read} from '../balance-live/client.js';
const $=s=>document.querySelector(s), info=m=>$('#auth-status').textContent=m;
const fragment=new URLSearchParams(location.hash.slice(1)),recovery=fragment.get('type')==='recovery';
const badLink=fragment.has('error')||fragment.has('error_code');
const key='math-survival.balance-admin.auth.v1';
// Only the explicitly remembered session persists after closing the browser.
let persistent=!recovery && !!localStorage.getItem(key);
const storage={
 getItem:k=> (persistent?localStorage:sessionStorage).getItem(k),
 setItem:(k,v)=>(persistent?localStorage:sessionStorage).setItem(k,v),
 removeItem:k=>{localStorage.removeItem(k);sessionStorage.removeItem(k);}
};
const client=window.supabase.createClient(host,'sb_publishable_FYYIpCExMZoTc2QiEyrRFw_ji7Ut1-I',{auth:{storageKey:key,storage,persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'implicit'}});
const callback=new URL('./',location.href).href;
async function authorized(){const {data,error}=await client.rpc('balance_admin');return !error && data===true;}
async function clear(){try{await client.auth.signOut({scope:'local'});}finally{storage.removeItem(key);}}
async function editor(){
 $('#login').hidden=true;$('#reset').hidden=true;$('#logout').hidden=false;info('');
 window.liveBalanceRequest=async options=>{
   if(!options)return read(client);
   const edit=JSON.parse(options.body);
   const {data,error}=await client.rpc('balance_publish',{expected:edit.revision,operation:edit.action,tuning:edit.config});
   if(error)throw Error(error.code==='40001'?'版本已更新，請重新載入。':'未能發布，請核對設定及登入狀態。');
   return Array.isArray(data)?data[0]:data;
 };
 await import('./editor.js?v=damage1');
}
async function guard(fn,button){button.disabled=true;try{await fn();}catch{info('未能連線，請稍後再試。');}finally{button.disabled=false;}}
$('#login').onsubmit=e=>{e.preventDefault();guard(async()=>{
 persistent=$('#remember').checked;storage.removeItem(key);
 const {error}=await client.auth.signInWithPassword({email:$('#email').value.trim(),password:$('#password').value});
 $('#password').value='';
 if(error){info('未能登入，請核對電郵及密碼。首次使用請先設定密碼。');return;}
 if(!await authorized()){await clear();info('此帳戶沒有管理權限。');return;}
 await editor();
},$('#signin'));};
$('#recover').onclick=()=>guard(async()=>{
 if(!$('#email').reportValidity())return;
 const {error}=await client.auth.resetPasswordForEmail($('#email').value.trim(),{redirectTo:callback});
 info(error?'未能寄出設定連結，請稍後再試。':'如電郵對應現有帳戶，請到收件匣開啟設定密碼連結。');
},$('#recover'));
$('#reset').onsubmit=e=>{e.preventDefault();guard(async()=>{
 const pw=$('#new-password'),again=$('#confirm-password');
 if(pw.value!==again.value){info('兩次輸入嘅密碼不同。');return;}
 const {error}=await client.auth.updateUser({password:pw.value});
 pw.value='';again.value='';
 if(error){info('未能更新，請使用符合要求的新密碼或重新索取連結。');return;}
 await clear();location.replace(callback+'?updated=1');
},$('#set-password'));};
$('#logout').onclick=async()=>{await clear();location.replace(callback);};
const {data:{session}}=await client.auth.getSession();
if(location.hash)history.replaceState(null,'',location.pathname+location.search);
if(badLink||(!session&&recovery)){info('連結已失效，請重新索取設定密碼連結。');}
else if(session && await authorized()){
 if(recovery){$('#login').hidden=true;$('#reset').hidden=false;info('請設定新密碼。');}
 else await editor();
}else if(session){await clear();info('此帳戶沒有管理權限。');}
else if(new URLSearchParams(location.search).has('updated'))info('密碼已更新，請用新密碼登入。');
