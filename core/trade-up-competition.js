const RAW_GOODS = ['ore', 'timber', 'salt'];

export const TRADE_UP_RULES = Object.freeze({
  seed: 20260827,
  durationDays: 3,
  roundsPerDay: 240,
  rounds: 720,
  totalComputeUnits: 36000,
  contestants: Object.freeze({ mica: 0.5, hermes: 0.5 }),
  startingCoins: 0,
});

export const TRADE_UP_RECIPES = Object.freeze([
  { id: 'tools', inputs: { ore: 2, timber: 2 }, work: 3, basePrice: 15, tier: 1 },
  { id: 'luxury', inputs: { tools: 1, salt: 2 }, work: 5, basePrice: 31, tier: 2 },
  { id: 'charter', inputs: { luxury: 2, tools: 1 }, work: 8, basePrice: 66, tier: 3 },
]);

const BASE_PRICES = Object.freeze({ ore: 3, timber: 3.5, salt: 4, tools: 15, luxury: 31, charter: 66 });
const GOODS = Object.keys(BASE_PRICES);
const RECIPE_BY_OUTPUT = new Map(TRADE_UP_RECIPES.map(recipe => [recipe.id, recipe]));

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state |= 0;
    state = state + 0x6d2b79f5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function createMarket(seed) {
  const random = mulberry32(seed);
  const previous = Object.fromEntries(GOODS.map(good => [good, 1]));
  return {
    prices: { ...BASE_PRICES },
    previous,
    next(round) {
      for (const good of GOODS) {
        const drift = (random() - 0.49) * 0.11;
        const seasonal = Math.sin((round + good.length * 13) / 18) * 0.025;
        previous[good] = this.prices[good] / BASE_PRICES[good];
        this.prices[good] = roundMoney(clamp(
          this.prices[good] * (1 + drift + seasonal),
          BASE_PRICES[good] * 0.55,
          BASE_PRICES[good] * 1.85,
        ));
      }
      return this.prices;
    },
  };
}

function inventoryValue(inventory, prices) {
  return GOODS.reduce((sum, good) => sum + (inventory[good] || 0) * prices[good], 0);
}

function canCraft(player, recipe) {
  return Object.entries(recipe.inputs).every(([good, amount]) => (player.inventory[good] || 0) >= amount);
}

function consumeInputs(player, recipe) {
  for (const [good, amount] of Object.entries(recipe.inputs)) player.inventory[good] -= amount;
}

function recipeMargin(recipe, prices) {
  const materialValue = Object.entries(recipe.inputs)
    .reduce((sum, [good, amount]) => sum + amount * prices[good], 0);
  return prices[recipe.id] - materialValue;
}

function createContestant(id, label, style, share, startingCoins) {
  return {
    id,
    label,
    style,
    share,
    coins: startingCoins,
    inventory: Object.fromEntries(GOODS.map(good => [good, 0])),
    computeUsed: 0,
    minedUnits: 0,
    craftedUnits: 0,
    craftedByRecipe: Object.fromEntries(TRADE_UP_RECIPES.map(recipe => [recipe.id, 0])),
    soldUnits: 0,
    soldByGood: Object.fromEntries(GOODS.map(good => [good, 0])),
    trades: 0,
    highestTier: 0,
    chainCompletions: 0,
    lastAction: 'waiting for the market',
    history: [],
  };
}

function missingIngredientFor(player, recipe) {
  return Object.entries(recipe.inputs)
    .filter(([good, amount]) => (player.inventory[good] || 0) < amount)
    .sort((a, b) => ((player.inventory[a[0]] || 0) / a[1]) - ((player.inventory[b[0]] || 0) / b[1]))[0]?.[0] || null;
}

function bestCraftable(player, prices) {
  return TRADE_UP_RECIPES
    .filter(recipe => canCraft(player, recipe))
    .sort((a, b) => b.tier - a.tier || recipeMargin(b, prices) - recipeMargin(a, prices))[0] || null;
}

function chooseMicaTarget(player, prices) {
  const candidates = TRADE_UP_RECIPES
    .slice()
    .sort((a, b) => b.tier - a.tier || recipeMargin(b, prices) - recipeMargin(a, prices));
  for (const recipe of candidates) {
    const target = resolveRawTarget(player, recipe);
    if (target) return target;
  }
  return null;
}

function chooseHermesTarget(player) {
  const target = player.inventory.luxury >= 2 && player.inventory.tools >= 1 ? RECIPE_BY_OUTPUT.get('charter')
    : player.inventory.tools > 0 ? RECIPE_BY_OUTPUT.get('luxury')
      : RECIPE_BY_OUTPUT.get('tools');
  return resolveRawTarget(player, target);
}

function resolveRawTarget(player, recipe) {
  let target = recipe;
  for (let depth = 0; depth < TRADE_UP_RECIPES.length + 1; depth += 1) {
    const missing = missingIngredientFor(player, target);
    if (!missing) return { recipe: target, missing: null };
    if (RAW_GOODS.includes(missing)) return { recipe: target, missing };
    const subRecipe = RECIPE_BY_OUTPUT.get(missing);
    if (!subRecipe) return null;
    target = subRecipe;
  }
  return null;
}

function mine(player, good, units, round) {
  const amount = Math.max(1, Math.floor(units / 4));
  player.inventory[good] += amount;
  player.minedUnits += amount;
  player.computeUsed += units;
  player.lastAction = `mined ${amount} ${good}`;
  return { round, actor: player.id, type: 'mine', detail: player.lastAction };
}

function craft(player, recipe, round) {
  consumeInputs(player, recipe);
  player.inventory[recipe.id] += 1;
  player.craftedUnits += 1;
  player.craftedByRecipe[recipe.id] += 1;
  player.highestTier = Math.max(player.highestTier, recipe.tier);
  if (recipe.tier === TRADE_UP_RECIPES.at(-1).tier) player.chainCompletions += 1;
  player.computeUsed += recipe.work;
  player.lastAction = `crafted ${recipe.id}`;
  return { round, actor: player.id, type: 'craft', detail: player.lastAction };
}

function sell(player, good, prices, round, reason = '', requestedAmount = null) {
  const amount = Math.min(player.inventory[good] || 0, requestedAmount ?? Number.POSITIVE_INFINITY);
  if (amount <= 0) return null;
  const fee = prices[good] * 0.04;
  const proceeds = amount * (prices[good] - fee);
  player.inventory[good] = 0;
  player.coins = roundMoney(player.coins + proceeds);
  player.soldUnits += amount;
  player.soldByGood[good] += amount;
  player.trades += 1;
  player.computeUsed += 2;
  player.lastAction = `sold ${amount} ${good}${reason ? ` · ${reason}` : ''}`;
  return { round, actor: player.id, type: 'sell', detail: player.lastAction };
}

function buyMissing(player, good, prices, round) {
  const price = prices[good];
  if (player.coins < price * 1.05) return null;
  player.coins = roundMoney(player.coins - price);
  player.inventory[good] += 1;
  player.trades += 1;
  player.computeUsed += 2;
  player.lastAction = `bought 1 ${good}`;
  return { round, actor: player.id, type: 'buy', detail: player.lastAction };
}

function chainReserve(player, good) {
  const luxury = Math.min(2, player.inventory.luxury || 0);
  if (good === 'luxury') return luxury;
  if (good === 'tools') return Math.min(player.inventory.tools || 0, 3 - luxury);
  return 0;
}

function shouldSellMica(player, prices) {
  for (const recipe of [...TRADE_UP_RECIPES].reverse()) {
    const amount = Math.max(0, (player.inventory[recipe.id] || 0) - chainReserve(player, recipe.id));
    if (amount > 0 && (prices[recipe.id] / BASE_PRICES[recipe.id] > 1.02 || recipeMargin(recipe, prices) < 0)) return { good: recipe.id, amount };
  }
  return null;
}

function shouldSellHermes(player, prices, round) {
  const goods = ['charter', 'luxury', 'tools', 'ore', 'timber', 'salt'];
  return goods.map(good => ({ good, amount: Math.max(0, (player.inventory[good] || 0) - chainReserve(player, good)) }))
    .find(({ good, amount }) => amount > 0 && (
      good === 'charter' || prices[good] > BASE_PRICES[good] * (round % 6 < 3 ? 0.95 : 1.08)
    )) || null;
}

function act(player, market, round, rules) {
  const budget = rules.totalComputeUnits * player.share / rules.rounds;
  let available = budget;
  const events = [];
  const emit = event => { if (event) events.push(event); };

  while (available >= 2) {
    const sellIntent = player.style === 'adaptive'
      ? shouldSellMica(player, market.prices)
      : shouldSellHermes(player, market.prices, round);
    if (sellIntent) {
      emit(sell(player, sellIntent.good, market.prices, round, player.style === 'adaptive' ? 'price signal' : 'momentum', sellIntent.amount));
      available -= 2;
      continue;
    }

    const craftable = bestCraftable(player, market.prices);
    if (craftable && available >= craftable.work) {
      emit(craft(player, craftable, round));
      available -= craftable.work;
      continue;
    }

    const target = player.style === 'adaptive' ? chooseMicaTarget(player, market.prices) : chooseHermesTarget(player);
    const missing = target?.missing;
    if (missing && RAW_GOODS.includes(missing) && available >= 4) {
      emit(mine(player, missing, 4, round));
      available -= 4;
      continue;
    }
    if (missing && !RAW_GOODS.includes(missing)) {
      const ingredient = RECIPE_BY_OUTPUT.get(missing);
      if (ingredient && canCraft(player, ingredient) && available >= ingredient.work) {
        emit(craft(player, ingredient, round));
        available -= ingredient.work;
        continue;
      }
    }
    if (player.coins > 0 && missing && available >= 2) {
      emit(buyMissing(player, missing, market.prices, round));
      available -= 2;
      continue;
    }
    const fallback = RAW_GOODS
      .slice()
      .sort((a, b) => market.prices[b] - market.prices[a])[0];
    if (available >= 4) {
      emit(mine(player, fallback, 4, round));
      available -= 4;
      continue;
    }
    break;
  }
  player.computeUsed = roundMoney(player.computeUsed);
  return events;
}

function snapshotPlayer(player, prices, rules) {
  const markedInventory = inventoryValue(player.inventory, prices);
  return {
    id: player.id,
    label: player.label,
    style: player.style,
    share: player.share,
    coins: roundMoney(player.coins),
    markedInventory: roundMoney(markedInventory),
    wealth: roundMoney(player.coins + markedInventory),
    computeUsed: roundMoney(player.computeUsed),
    computeBudget: roundMoney(rules.totalComputeUnits * player.share),
    minedUnits: player.minedUnits,
    craftedUnits: player.craftedUnits,
    soldUnits: player.soldUnits,
    trades: player.trades,
    craftedByRecipe: { ...player.craftedByRecipe },
    soldByGood: { ...player.soldByGood },
    highestTier: player.highestTier,
    chainCompletions: player.chainCompletions,
    lastAction: player.lastAction,
    inventory: { ...player.inventory },
  };
}

export function createTradeUpCompetition(options = {}) {
  const rules = { ...TRADE_UP_RULES, ...options, contestants: { ...TRADE_UP_RULES.contestants, ...(options.contestants || {}) } };
  const market = createMarket(rules.seed);
  const players = [
    createContestant('mica', 'Mica', 'adaptive', rules.contestants.mica, rules.startingCoins),
    createContestant('hermes', 'Hermes', 'momentum', rules.contestants.hermes, rules.startingCoins),
  ];
  return {
    rules,
    round: 0,
    running: true,
    finished: false,
    winner: null,
    market,
    players,
    events: [],
    history: [],
  };
}

export function stepTradeUpCompetition(state) {
  if (state.finished) return state;
  state.round += 1;
  const prices = state.market.next(state.round);
  const roundEvents = state.players.flatMap(player => act(player, state.market, state.round, state.rules));
  state.events = roundEvents.slice(-8);
  state.history.push({
    round: state.round,
    prices: { ...prices },
    players: state.players.map(player => snapshotPlayer(player, prices, state.rules)),
  });
  if (state.round >= state.rules.rounds) {
    state.finished = true;
    state.running = false;
    const [mica, hermes] = state.players.map(player => snapshotPlayer(player, prices, state.rules));
    state.winner = mica.wealth === hermes.wealth ? 'tie' : mica.wealth > hermes.wealth ? 'mica' : 'hermes';
  }
  return state;
}

export function runTradeUpCompetition(options = {}) {
  const state = createTradeUpCompetition(options);
  while (!state.finished) stepTradeUpCompetition(state);
  return state;
}

export function getTradeUpSnapshot(state) {
  const prices = state.market.prices;
  const players = state.players.map(player => snapshotPlayer(player, prices, state.rules));
  return {
    round: state.round,
    rounds: state.rules.rounds,
    finished: state.finished,
    winner: state.winner,
    prices: { ...prices },
    players,
    events: state.events.slice(),
  };
}
