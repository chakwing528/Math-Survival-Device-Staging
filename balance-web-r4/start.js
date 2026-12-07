import {defaults,applyBalance} from './balance.js';
import {WEAPONS,MONSTER_BASE,SETTINGS} from '../batch3/candidate/js/config.js?v=44';
if (!globalThis.MathSurvivalDeviceStaging || globalThis.MathSurvivalCloud?.GAS_URL !== '') throw Error('Staging isolation required');
applyBalance({"player":[10,10,10,10,10,10,10,10,10,10],"enemy":[1,1.5,2,2.5,4],"supply":[8,5]},WEAPONS,MONSTER_BASE,SETTINGS);
const notice=document.getElementById('device-staging-notice');
const label=()=>{const n=document.getElementById('device-staging-notice');if(n)n.textContent='Web 平衡測試 · 第 4 版 · TEST/00 · 排行榜及成績上傳已停用';};
if(notice)label();else window.addEventListener('DOMContentLoaded',label,{once:true});
await import('../batch3/candidate/js/main.js?v=44');
