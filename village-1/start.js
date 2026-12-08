import {applyBalance} from '../balance-live/local-balance.js';
import {WEAPONS,MONSTER_BASE,SETTINGS} from '../batch3/candidate/js/config.js?v=44';
if(globalThis.MathSurvivalCloud?.GAS_URL!==''||!globalThis.MathSurvivalDeviceStaging)throw Error('Preview isolation required');
applyBalance({player:[10,10,10.5,10.5,11,11,11.5,11.5,12,12],enemy:[3,3.5,4,4.5,5],supply:[8,5],waves:[0,15,15,15,15],counts:[10,8,6,3,1]},WEAPONS,MONSTER_BASE,SETTINGS);
await import('../batch3/candidate/js/main.js?v=44');
const label=()=>{const el=document.querySelector('#device-staging-notice');if(el)el.textContent=(location.pathname.endsWith('baseline.html')?'A · 原有場地':'B · 石嶺村｜村口 → 紅頂民居 → 倉庫')+' · 五波對照 · 不上傳成績';};label();window.addEventListener('load',label,{once:true});
