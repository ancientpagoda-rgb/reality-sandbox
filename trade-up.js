import { createTradeUpCompetition, getTradeUpSnapshot, stepTradeUpCompetition } from './core/trade-up-competition.js';

const elements = {
  status: document.getElementById('status'),
  winner: document.getElementById('winner'),
  ruleBudget: document.getElementById('rule-budget'),
  chart: document.getElementById('wealth-chart'),
  toggle: document.getElementById('toggle-run'),
  step: document.getElementById('step-once'),
  reset: document.getElementById('reset'),
  speed: document.getElementById('speed'),
  speedReadout: document.getElementById('speed-readout'),
  allocation: document.getElementById('allocation'),
  ledger: document.getElementById('ledger'),
  micaWealth: document.getElementById('mica-wealth'),
  hermesWealth: document.getElementById('hermes-wealth'),
  micaStats: document.getElementById('mica-stats'),
  hermesStats: document.getElementById('hermes-stats'),
  micaChain: document.getElementById('mica-chain'),
  hermesChain: document.getElementById('hermes-chain'),
  chainStatus: document.getElementById('chain-status'),
};

let state = createTradeUpCompetition();
let running = true;
let speed = Number(elements.speed.value) || 8;
let lastFrame = performance.now();
let carry = 0;

function money(value) { return `${Number(value).toFixed(2)} coins`; }

function renderStats(target, player) {
  target.innerHTML = [
    ['Coins', money(player.coins)],
    ['Inventory', money(player.markedInventory)],
    ['Compute', `${player.computeUsed.toFixed(0)} / ${player.computeBudget.toFixed(0)}`],
    ['Mined', player.minedUnits],
    ['Crafted', player.craftedUnits],
    ['Sold', player.soldUnits],
    ['Last', player.lastAction],
  ].map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('');
}

function renderChain(target, player) {
  const crafted = player.craftedByRecipe;
  target.textContent = `tier ${player.highestTier}/3 · ${crafted.tools} tools · ${crafted.luxury} luxury · ${crafted.charter} charters`;
}

function drawChart() {
  const canvas = elements.chart;
  const ratio = window.devicePixelRatio || 1;
  const width = canvas.clientWidth || 600;
  const height = canvas.clientHeight || 230;
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const history = state.history;
  const max = Math.max(1, ...history.flatMap(item => item.players.map(player => player.wealth)));
  const pad = { left: 34, right: 14, top: 16, bottom: 24 };
  ctx.strokeStyle = 'rgba(123,179,156,.13)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = pad.top + (height - pad.top - pad.bottom) * i / 3;
    ctx.beginPath(); ctx.moveTo(pad.left, y); ctx.lineTo(width - pad.right, y); ctx.stroke();
    ctx.fillStyle = 'rgba(155,176,170,.72)'; ctx.font = '10px ui-monospace, monospace'; ctx.fillText(money(max * (1 - i / 3)), 5, y + 3);
  }
  for (const [index, color] of [[0, '#d8af68'], [1, '#7bb9c4']]) {
    ctx.strokeStyle = color; ctx.lineWidth = 2.3; ctx.beginPath();
    history.forEach((item, point) => {
      const x = pad.left + (width - pad.left - pad.right) * (point / Math.max(1, history.length - 1));
      const y = pad.top + (height - pad.top - pad.bottom) * (1 - item.players[index].wealth / max);
      if (point === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(155,176,170,.72)'; ctx.font = '10px ui-monospace, monospace'; ctx.fillText(`round ${state.round}`, pad.left, height - 7);
}

function render() {
  const snapshot = getTradeUpSnapshot(state);
  elements.status.textContent = `Round ${snapshot.round} / ${snapshot.rounds}`;
  elements.ruleBudget.textContent = `${state.rules.totalComputeUnits.toLocaleString()} units`;
  elements.winner.textContent = snapshot.finished ? (snapshot.winner === 'tie' ? 'tie' : `${snapshot.winner} wins`) : 'running';
  elements.toggle.textContent = running && !state.finished ? 'Pause' : 'Run';
  const [mica, hermes] = snapshot.players;
  elements.micaWealth.textContent = money(mica.wealth);
  elements.hermesWealth.textContent = money(hermes.wealth);
  renderStats(elements.micaStats, mica);
  renderStats(elements.hermesStats, hermes);
  renderChain(elements.micaChain, mica);
  renderChain(elements.hermesChain, hermes);
  const leader = mica.chainCompletions === hermes.chainCompletions
    ? 'Both strategies are progressing evenly through the chain.'
    : `${mica.chainCompletions > hermes.chainCompletions ? 'Mica' : 'Hermes'} is leading the charter chain with ${Math.max(mica.chainCompletions, hermes.chainCompletions)} completions.`;
  elements.chainStatus.textContent = leader;
  elements.allocation.textContent = `Each contestant receives ${mica.computeBudget.toFixed(0)} of ${state.rules.totalComputeUnits.toFixed(0)} fixed compute units. Browser logical cores: ${navigator.hardwareConcurrency || 'unknown'} (advisory; no OS-level partitioning).`;
  elements.ledger.innerHTML = snapshot.events.length
    ? snapshot.events.slice().reverse().map(event => `<li>r${event.round} · ${event.actor} ${event.detail}</li>`).join('')
    : '<li>no ledger entries yet</li>';
  drawChart();
}

function reset() { state = createTradeUpCompetition(); running = true; carry = 0; render(); }

elements.toggle.addEventListener('click', () => { if (state.finished) reset(); else { running = !running; render(); } });
elements.step.addEventListener('click', () => { running = false; stepTradeUpCompetition(state); render(); });
elements.reset.addEventListener('click', reset);
elements.speed.addEventListener('input', () => { speed = Number(elements.speed.value); elements.speedReadout.textContent = `${speed} rounds/s`; });
window.addEventListener('resize', drawChart);

function frame(now) {
  const elapsed = Math.min(100, now - lastFrame); lastFrame = now;
  if (running && !state.finished) {
    carry += elapsed / 1000 * speed;
    while (carry >= 1 && !state.finished) { stepTradeUpCompetition(state); carry -= 1; }
    render();
  }
  requestAnimationFrame(frame);
}

elements.speedReadout.textContent = `${speed} rounds/s`;
render();
requestAnimationFrame(frame);
