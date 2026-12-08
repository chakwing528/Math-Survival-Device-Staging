// Local 3D experiment only. Values use the same raw units as the game.
export function defaults() {
  return { player: [5,5.5,5.5,6,6,6,6.5,6.5,6.5,6.5],
    enemy: [0.6,0.8,1,1.15,1.8], supply: [8,5] };
}
const five=(a,min,max)=>Array.isArray(a)&&a.length===5&&Array.from(a).every(n=>Number.isSafeInteger(n)&&n>=min&&n<=max);
export const defaultDamage=Object.freeze([4,6,8,10,12,14,16,18,20]);
export function valid(config) {
  return !!config && (config.damage===undefined || (Array.isArray(config.damage)&&config.damage.length===9&&Array.from(config.damage).every(n=>Number.isInteger(n)&&n>=1&&n<=1000000))) && (config.counts===undefined || (five(config.counts,0,30)&&config.counts.some(n=>n>0))) && (config.hp===undefined || five(config.hp,1,Number.MAX_SAFE_INTEGER)) && (config.waves===undefined || (Array.isArray(config.waves)&&config.waves.length===5&&Array.from(config.waves).every(x=>Number.isInteger(x)&&x>=0&&x<=300))) && Object.entries({player:[10,0.1,30],enemy:[5,0.1,10],supply:[2,1,300]})
    .every(([key,[length,min,max]]) => Array.isArray(config[key]) && config[key].length === length &&
      Array.from(config[key]).every(n => Number.isFinite(n) && n >= min && n <= max));
}
export function applyBalance(config, weapons, monsters, settings) {
  if (!valid(config)) throw Error('無效的平衡設定');
  settings.waveCounts=[...(config.counts??[10,8,6,3,1])];settings.waveHp=[...(config.hp??[8,16,30,50,100])];
  settings.waveDelays=[...(config.waves??[0,15,15,15,15])];
  Object.assign(settings,{basePlayerSpeed:config.player[0],lootBoxInterval:config.supply[0],ammoBoxInterval:config.supply[1]});
  weapons.forEach((w,i) => Object.assign(w,{playerSpeed:config.player[i+1],damage:(config.damage??defaultDamage)[i],bullets:1,
    fireRate:5,reloadAmmo:300,magCapacity:100,ammoBoxRefill:60}));
  monsters.forEach((m,i) => Object.assign(m,{speed:config.enemy[i],hp:settings.waveHp[i],count:1,
    name:['木乃伊兵','狂暴木乃伊','沙漠石魔','劇毒巨妖','深淵領主 (Boss)'][i]}));
}
