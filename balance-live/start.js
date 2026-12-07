import {connect,read} from './client.js';
import {createBalanceReceiver} from './live-balance.js';
import {applyBalance} from './local-balance.js';
import {WEAPONS,MONSTER_BASE,SETTINGS} from '../batch3/candidate/js/config.js?v=44';
if(!globalThis.MathSurvivalDeviceStaging || globalThis.MathSurvivalCloud?.GAS_URL!=='')throw Error('Test isolation required');
const fallback={player:Array(10).fill(10),enemy:[1,1.5,2,2.5,4],supply:[8,5]};
applyBalance(fallback,WEAPONS,MONSTER_BASE,SETTINGS);
const receive=createBalanceReceiver({weapons:WEAPONS,monsters:MONSTER_BASE,settings:SETTINGS,currentGame:()=>window.__game});
const client=connect(),cache='ms.live.balance.fzupezoh.v1';
let rev=4,online=false,subscribed=false;
function label(){
 const el=document.getElementById('device-staging-notice');
 if(el)el.textContent='即時平衡測試 · 第 '+rev+' 版 · '+(online?(subscribed?'即時連線':'定時核對'):'使用已知設定')+' · TEST/00 · 不上傳成績';
}
function apply(row){
 if(receive(row)){rev=row.revision;try{localStorage.setItem(cache,JSON.stringify({revision:rev,active:row.active}));}catch{}}
 label();
}
try{const row=JSON.parse(localStorage.getItem(cache));if(row?.revision>=4)apply(row);}catch{}
async function refresh(){try{const row=await read(client);online=true;apply(row);}catch{online=false;label();}}
client.channel('game-balance').on('postgres_changes',{event:'UPDATE',schema:'public',table:'balance_live'},({new:row})=>{online=true;apply(row);})
 .subscribe(s=>{subscribed=s==='SUBSCRIBED';if(subscribed)refresh();else label();});
window.addEventListener('online',refresh);window.addEventListener('offline',()=>{online=false;label();});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
document.addEventListener('DOMContentLoaded',label,{once:true});
setInterval(()=>{if(!document.hidden)refresh();},15000);
await Promise.race([refresh(),new Promise(r=>setTimeout(r,2000))]);
await import('../batch3/candidate/js/main.js?v=44');
