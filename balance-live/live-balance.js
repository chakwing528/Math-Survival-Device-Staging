import {valid,defaultDamage} from './local-balance.js';

// One receiver per browser tab. Persisting the row and authorizing the
// publisher are separate from delivering it to a running 3D simulation.
export function createBalanceReceiver({weapons, monsters, settings, currentGame}) {
    let revision = 0;
    return row => {
        if (!row || !Number.isSafeInteger(row.revision) || row.revision <= revision || !valid(row.active)) return false;
        const {player, enemy, supply} = row.active;
        const game = currentGame();
        settings.waveDelays=[...(row.active.waves??[0,15,15,15,15])];
        settings.waveCounts=[...(row.active.counts??[10,8,6,3,1])];settings.waveHp=[...(row.active.hp??[8,16,30,50,100])];
        game?.setFutureWaves?.(settings.waveCounts,settings.waveHp);
        game?.setWaveDelays?.(settings.waveDelays);
        if (game) {
            // Preserve the fraction of each interval already elapsed, including
            // an already-due drop; the normal game loop still owns spawning.
            game.lootTimer = game.lootTimer / settings.lootBoxInterval * supply[0];
            game.ammoTimer = game.ammoTimer / settings.ammoBoxInterval * supply[1];
            for (const e of game.enemies) e.speed = enemy[e.tier - 1] * 3;
        }
        settings.basePlayerSpeed = player[0];
        [settings.lootBoxInterval, settings.ammoBoxInterval] = supply;
        weapons.forEach((w,i) => { w.playerSpeed = player[i+1]; w.damage=(row.active.damage??defaultDamage)[i]; });
        monsters.forEach(m => { m.speed = enemy[m.tier-1]; });
        revision = row.revision;
        return true;
    };
}
