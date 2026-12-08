// Only balance-live imports this variant. The different query resolves the base
// class without recursively matching the live page's exact import-map entry.
import {Game as BaseGame} from '../batch3/candidate/js/game.js?v=44&base=waves';
import {MONSTER_BASE,SETTINGS} from '../batch3/candidate/js/config.js?v=44';
const counts=[10,8,6,3,1],defaults=[0,15,15,15,15];
const times=v=>Array.isArray(v)&&v.length===5&&v.every(n=>Number.isInteger(n)&&n>=0&&n<=300)?[...v]:[...defaults];
export class Game extends BaseGame {
 constructor(...args){
  super(...args);
  this.waveTier=0;this.waveDelays=times(SETTINGS.waveDelays);this.waveRemaining=this.waveDelays[0];
  this.monsterQueue.length=0;this.monstersLeft.fill(0);
  this.counts=[...counts];this.waveHp=[8,16,30,50,100];this.setFutureWaves(SETTINGS.waveCounts??counts,SETTINGS.waveHp??this.waveHp);
  this.waveRemaining=this.waveDelays[this.nextTier()-1]??0;
 }
 nextTier(){const i=this.counts.findIndex((n,i)=>i>=this.waveTier&&n>0);return i<0?6:i+1;}
 setFutureWaves(nums,hp){
  for(let i=this.waveTier;i<5;i++){this.counts[i]=nums[i];this.waveHp[i]=hp[i];}
  this.TOTAL_MONSTERS=this.counts.reduce((s,n)=>s+n,0);this._activeEnemyLimit=this.TOTAL_MONSTERS;this.waveSchoolKills=-1;
 }
 start(){this.waveStamp=performance.now();if(!this.waveTier && this.waveRemaining===0)this._launchWave();super.start();}
 resume(...args){const resumed=super.resume(...args);if(resumed)this.waveStamp=performance.now();return resumed;}
 setWaveDelays(value){
  const next=times(value),i=this.nextTier()-1;
  if(i<5)this.waveRemaining=Math.max(0,next[i]-(this.waveElapsed||0));
  this.waveDelays=next;this._updateHUD(true);
 }
 _launchWave(){
  if(this.nextTier()>5)return;
  const tier=this.waveTier=this.nextTier(),n=this.counts[tier-1],cfg={...MONSTER_BASE.find(m=>m.tier===tier),hp:this.waveHp[tier-1]};
  this.monstersLeft[tier]=n;
  for(let i=0;i<n;i++){this.monsterQueue.push(cfg);super._spawnEnemy();}
  this.waveElapsed=0;this.waveRemaining=this.waveDelays[this.nextTier()-1]??0;this._updateHUD(true);
 }
 _tickWave(elapsed){
  if(this.state!=='PLAYING')return;
  if(this.nextTier()>5){if(this.kills>=this.TOTAL_MONSTERS)this._endGame(true);return;}
  this.waveElapsed=(this.waveElapsed||0)+elapsed;
  this.waveRemaining=Math.max(0,this.waveDelays[this.nextTier()-1]-this.waveElapsed);
  if(this.waveRemaining===0||(this.waveTier>0&&this.monstersLeft[this.waveTier]===0))this._launchWave();
 }
 _updatePlaying(dt){
  const now=performance.now();this._tickWave(Math.max(0,(now-this.waveStamp)/1000));this.waveStamp=now;
  super._updatePlaying(dt);
 }
 _killEnemy(enemy){if(!enemy.dying && this.enemies.includes(enemy))super._killEnemy(enemy);}
 _updateZone(dt){
  if(!this.school)return super._updateZone(dt);
  if(this.zoneMesh)this.zoneMesh.visible=false;
  if(this.waveSchoolKills===this.kills)return;
  this.waveSchoolKills=this.kills;this.ui.zoneVignette.style.opacity='0';
  this.ui.zoneTimer.textContent='校園清剿：已擊敗 '+this.kills+' / '+this.TOTAL_MONSTERS;
  this.ui.zoneTimer.style.color='#fca5a5';
 }
 _updateHUD(force){
  super._updateHUD(force);if(this.waveTier===undefined)return;
  const tier=this.waveTier,live=this.enemies.length,sec=Math.ceil(this.waveRemaining);
  const next=this.nextTier();if(this.enemies.some(e=>e.tier===5&&!e.dying))this.ui.bossBar.style.display='block';
  const key=[tier,live,next,next>5?0:sec].join(':');if(!force && this.waveHudKey===key)return;
  this.waveHudKey=key;this.ui.statLeft.textContent=live;
  if(tier===0){this.ui.monsters.textContent='首波 Lv'+next+' · '+this.counts[next-1]+' 隻：'+sec+' 秒';return;}
  this.ui.monsters.textContent='第 '+tier+'/5 波 · Lv'+tier+' 剩 '+this.monstersLeft[tier]+'/'+this.counts[tier-1]+' 隻\n'+
    (next>5?'最後一波':'下一波 Lv'+next+'：'+String(sec).padStart(2,'0')+' 秒');
 }
}
