import {syncStatus} from './dual-status.js?v=damage1';
import {valid} from '../balance-live/local-balance.js';
const form=document.querySelector('#editor'), message=document.querySelector('#message');
const inputs={},draftKey='math-survival.cloud-balance.draft.v1';
let state;
const groups=[
  ['damage','每發子彈傷害',Array.from({length:9},(_,i)=>'武器 Lv.'+(i+1)),1,1000000,0],
  ['player','玩家移動速度',['空手',...Array.from({length:9},(_,i)=>'武器 Lv.'+(i+1))],0.1,30,1.5],
  ['enemy','怪物移動速度',['一級','二級','三級','四級','Boss'],0.1,10,3],
  ['supply','補給間隔',['武器箱','彈藥箱'],1,300,0]
];
for(const [key,title,labels,min,max,factor] of groups){
  const field=document.createElement('fieldset'),legend=document.createElement('legend'),grid=document.createElement('div');
  legend.textContent=title;grid.className='grid';field.append(legend,grid);document.querySelector('#fields').append(field);
  inputs[key]=labels.map(name=>{
    const label=document.createElement('label'),input=document.createElement('input'),hint=document.createElement('small');
    input.type='number';Object.assign(input,{min,max,step:key==='damage'||key==='waves'?'1':'any',required:true});
    const update=()=>{hint.textContent=factor && Number.isFinite(input.valueAsNumber)?'基礎速度 '+Number((input.valueAsNumber*factor).toFixed(2))+' 單位／秒':factor?'請輸入速度':key==='damage'?'HP／發':'秒';};
    input.oninput=update;label.append(name,input,hint);grid.append(label);return input;
  });
}
const waveDefaults={waves:[0,15,15,15,15],counts:[10,8,6,3,1],hp:[8,16,30,50,100]};
const panel=document.createElement('fieldset'), title=document.createElement('legend');
title.textContent='每波出怪設定';panel.append(title);document.querySelector('#fields').prepend(panel);
for(const k of Object.keys(waveDefaults))inputs[k]=[];
for(let i=0;i<5;i++){
 const row=document.createElement('div');row.className='grid';row.style.gridTemplateColumns='repeat(3,minmax(0,1fr))';
 const name=document.createElement('strong');name.textContent=i===4?'第 5 波 · Boss':'第 '+(i+1)+' 波';panel.append(name,row);
 for(const [key,caption,min,max] of [['waves',i?'上波後（秒）':'開局後（秒）',0,300],['counts','數量（隻）',0,30],['hp','每隻 HP',1,Number.MAX_SAFE_INTEGER]]){
  const label=document.createElement('label'),input=document.createElement('input');
  Object.assign(input,{type:'number',min,max,step:1,required:true});input.style.minWidth='0';input.setAttribute('aria-label',name.textContent+' '+caption);
  label.append(caption,input);row.append(label);inputs[key].push(input);input.oninput=()=>{};
 }
}

function fill(config){for(const [k,list] of Object.entries(inputs))list.forEach((v,i)=>{v.value=(config[k]??(k==='damage'?[4,6,8,10,12,14,16,18,20]:waveDefaults[k]))[i];v.oninput();});}
const values=()=>Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,v.map(n=>n.valueAsNumber)]));
const request=window.liveBalanceRequest;
function render(){fill(state.active);form.hidden=false;document.querySelector('#restore').disabled=!state.previous;message.textContent='使用中：第 '+state.revision+' 版';}
try{
  state=await request();render();await reportBoth(false);
  try{const draft=JSON.parse(localStorage.getItem(draftKey));if(draft?.revision===state.revision && valid(draft.config)){fill(draft.config);message.textContent+=' · 已載入未發布草稿';}}catch{}
}catch{message.textContent='未能讀取設定，請確認網絡連線後重新登入。';}
document.querySelector('#save').onclick=()=>{if(!form.reportValidity())return;try{localStorage.setItem(draftKey,JSON.stringify({revision:state.revision,config:values()}));message.textContent='草稿已儲存在此瀏覽器，未有發布。';}catch{message.textContent='瀏覽器未能儲存草稿。';}};
let busy=false;
async function edit(action){
  if(busy)return;if(action==='publish' && (!form.reportValidity() || !valid(values()))){message.textContent='請核對數值，至少一波要有怪物。';return;}
  busy=true;
  try{state=await request({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:state.revision,action,config:values()})});
    try{localStorage.removeItem(draftKey);}catch{}
    render();await reportBoth(true);
  }catch(e){message.textContent=e.message;}finally{busy=false;}
}
form.onsubmit=e=>{e.preventDefault();edit('publish');};
document.querySelector('#restore').onclick=()=>{if(confirm('回復上一版設定？進行中的測試局亦會同步。'))edit('rollback');};

async function reportBoth(notify){
 const retry=document.querySelector('#retry-sync');
 try{
  const result=await syncStatus(()=>request(),notify);
  if(result.stage.revision!==state.revision){state=result.stage;render();}
  message.textContent=result.label;retry.hidden=result.equal||result.stage.revision<12;
 }catch(e){message.textContent='測試版：第 '+state.revision+' 版 · 正式版：未能確認';retry.hidden=state.revision<12;}
}
document.querySelector('#retry-sync').onclick=async()=>{if(busy)return;busy=true;try{await reportBoth(true);}finally{busy=false;}};
