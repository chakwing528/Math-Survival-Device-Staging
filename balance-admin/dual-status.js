const url='https://math-survival-production.pages.dev/api/balance';
export async function syncStatus(readStage,notify=false){
 const stage=await readStage();
 const r=await fetch(url,{method:notify?'POST':'GET',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('測試版：第 '+stage.revision+' 版 · 正式版：未確認。可按「重試同步」，毋須重新發布。');
 const prod=await r.json();
 const equal=prod.revision===stage.revision&&['player','enemy','supply','waves','counts','hp','damage'].every(k=>JSON.stringify(prod.active?.[k])===JSON.stringify(stage.active?.[k]));
 return {stage,prod,equal,label:'測試版：第 '+stage.revision+' 版 · 正式版：第 '+prod.revision+' 版'+(equal?' · 已同步':' · 未同步')};
}
