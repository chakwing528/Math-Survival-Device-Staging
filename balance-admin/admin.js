import {connect,read} from '../balance-live/client.js';
const client=connect(true),status=document.querySelector('#auth-status');
document.querySelector('#send-link').onclick=async()=>{
 const email=document.querySelector('#email');if(!email.reportValidity())return;
 const button=document.querySelector('#send-link');button.disabled=true;
 try{
   const {error}=await client.auth.signInWithOtp({email:email.value.trim(),options:{emailRedirectTo:new URL('./',location.href).href}});
   status.textContent=error?'未能寄出登入連結：'+error.message:'請到收件匣，在你想使用後台的裝置開啟登入連結。';
 }catch{status.textContent='暫時未能連線，請稍後再試。';}finally{button.disabled=false;}
};
const {data:{session}}=await client.auth.getSession();
if(session){
 const {data:allowed,error}=await client.rpc('balance_admin');
 if(!error && allowed){
    document.querySelector('#login').hidden=true;
    const logout=document.querySelector('#logout');
    if(logout){logout.hidden=false;logout.onclick=async()=>{try{await client.auth.signOut({scope:'local'});}finally{location.replace(new URL('./',location.href));}};}
    window.liveBalanceRequest=async options=>{
      if(!options)return read(client);
      const edit=JSON.parse(options.body);
      const {data,error}=await client.rpc('balance_publish',{expected:edit.revision,operation:edit.action,tuning:edit.config});
      if(error)throw Error(error.code==='40001'?'版本已更新，請重新載入後再編輯。':'未能發布。請重新登入或核對數值。');
      return Array.isArray(data)?data[0]:data;
    };
    await import('./editor.js');
 }else{await client.auth.signOut({scope:'local'});status.textContent='此身份沒有發布權限。';}
}
