import { createTradeUpCompetition, getTradeUpSnapshot, runTradeUpCompetition } from '../core/trade-up-competition.js';

const first = getTradeUpSnapshot(runTradeUpCompetition());
const second = getTradeUpSnapshot(runTradeUpCompetition());

if (JSON.stringify(first) !== JSON.stringify(second)) throw new Error('Trade-up contest is not deterministic.');
if (first.round !== 720 || !first.finished) throw new Error('Trade-up contest did not finish at the configured round.');
if (first.players.length !== 2 || first.players.some(player => player.computeBudget !== 18000)) {
  throw new Error('Trade-up contest did not split the compute budget equally.');
}
if (first.players.some(player => player.computeUsed > player.computeBudget)) throw new Error('A contestant exceeded its compute budget.');
if (!first.players.every(player => player.craftedUnits > 0 && player.trades > 0)) throw new Error('A contestant failed to participate in the trade-up chain.');
if (!first.players.every(player => player.highestTier === 3 && player.chainCompletions > 0 && player.craftedByRecipe.charter > 0)) {
  throw new Error('A contestant failed to complete the final charter tier.');
}

const custom = createTradeUpCompetition({ startingCoins: 123 });
if (custom.players.some(player => player.coins !== 123)) throw new Error('Custom starting coins were not applied.');

console.log(JSON.stringify({
  winner: first.winner,
  round: first.round,
  players: first.players.map(player => ({
    id: player.id,
    wealth: player.wealth,
    computeBudget: player.computeBudget,
    computeUsed: player.computeUsed,
    craftedUnits: player.craftedUnits,
  })),
}));
