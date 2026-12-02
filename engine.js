'use strict';
// 게임 규칙. 방장 기기에서만 실행되며 화면 코드와 분리되어 있습니다.
const Engine = (() => {
  const SUITS = ['♠', '♥', '♦', '♣'];
  const START_HP = 60, SLOTS = 6, START_TOKENS = 2, MAX_TOKENS = 5, PREP_SEC = 45, EVENT_SEC = 30;
  const STAGE_TURNS = 5;
  // 스테이지별 등장 비중 (%): [2~6, 7~10, J~A, 특수]
  const ODDS = [[75, 20, 4, 1], [40, 42, 12, 6], [15, 40, 33, 12], [7, 23, 52, 18]];
  const EVENTS = {
    steal:   {icon:'🥷', name:'스틸', desc:'상대 카드를 훔쳐 내 카드 1장 자리에 넣어요. 상대의 빈자리는 새 카드로 채워져요', need:['mine', 'theirs']},
    swap:    {icon:'🤝', name:'강제 교환', desc:'내 카드 1장과 상대 카드 1장을 맞바꿔요', need:['mine', 'theirs']},
    change:  {icon:'🔄', name:'카드 체인지', desc:'내 카드 1장을 버리고 새 카드를 받아요', need:['mine']},
    sleight: {icon:'🎩', name:'밑장 빼기', desc:'나만 보는 2장 중 1장을 골라 내 카드와 바꿔요', need:['index', 'mine']},
    burn:    {icon:'🔥', name:'카드 태우기', desc:'딜러 카드 1장을 태우고 그 자리에 새로 깔아요', need:['table']},
    vault:   {icon:'🔒', name:'금고', desc:'내 카드 1장을 이번 스테이지 동안 스틸과 교환에서 지켜요', need:['mine']},
    double:  {icon:'✌️', name:'더블 드로우', desc:'이번 턴에는 뽑은 카드 중 2장까지 가져갈 수 있어요', need:[]}
  };
  // 아이템 카드: 덱에 섞여 있고, 가져가면 전장이 아니라 소지품(최대 2개)으로 들어가요
  const ITEMS = {
    trade:  {icon:'🔁', name:'맞교환', desc:'내 카드 1장과 상대 카드 1장을 바로 맞바꿔요'},
    curse:  {icon:'📉', name:'하락의 저주', desc:'상대 카드 1장의 숫자를 4 낮춰요 (최소 2)'},
    polish: {icon:'📈', name:'연마', desc:'내 카드 1장의 숫자를 3 높여요 (최대 A)'},
    paint:  {icon:'🎨', name:'문양 물감', desc:'카드 1장(내 것이나 상대 것)의 문양을 원하는 문양으로 바꿔요'}
  };
  const MAX_ITEMS = 2;
  const HAND_BONUS = [0, 0.04, 0.08, 0.12, 0.22, 0.26, 0.32, 0.42, 0.6]; // 족보 등급별 팀 전체 능력치 보너스
  const stageOf = round => Math.floor((round - 1) / STAGE_TURNS) + 1;
  const turnOf = round => (round - 1) % STAGE_TURNS + 1;
  // 특수 카드: 숫자와 무늬가 없고, 덱에 종류별로 2장씩 들어 있음
  const SPECIALS = {
    joker:  {name:'조커',     icon:'🃏', hp:32, atk:8,  desc:'만능: 가장 많은 무늬와 가장 좋은 숫자 묶음에 합류하고, 스트레이트의 빈칸도 채워요'},
    bomb:   {name:'폭탄',     icon:'💣', hp:26, atk:4,  desc:'쓰러지면 모든 적에게 피해 12'},
    guard:  {name:'수호기사', icon:'🛡️', hp:62, atk:4,  desc:'도발: 적들이 이 카드를 먼저 공격해요'},
    sniper: {name:'저격수',   icon:'🎯', hp:22, atk:9,  desc:'줄과 도발을 무시하고 체력이 가장 낮은 적을 노려요'},
    angel:  {name:'천사',     icon:'👼', hp:30, atk:4,  desc:'행동할 때마다 아군 전체 3 회복'},
    vamp:   {name:'흡혈귀',   icon:'🧛', hp:34, atk:8,  desc:'입힌 피해만큼 체력을 회복해요'},
    frost:  {name:'얼음마녀', icon:'❄️', hp:30, atk:6,  desc:'처음 두 번 공격한 적은 다음 행동을 못 해요'},
    mirror: {name:'거울',     icon:'🪞', hp:20, atk:5,  desc:'전투 시작 때 같은 세로줄의 적(없으면 가장 센 적)의 공격력과 체력을 복사해요'}
  };
  const AUGMENTS = {
    ironwall:  {icon:'🧱', name:'철벽', desc:'앞줄 아군의 체력 +25%'},
    backline:  {icon:'🏹', name:'후방 화력', desc:'뒷줄 아군의 공격력 +35%'},
    leech:     {icon:'🩸', name:'피의 계약', desc:'모든 아군이 입힌 피해의 25%를 회복해요'},
    volley:    {icon:'☄️', name:'선제 포격', desc:'전투 시작 때 모든 적에게 피해 4'},
    phoenix:   {icon:'🔥', name:'불사조', desc:'전투마다 처음 쓰러진 아군이 체력 40%로 부활해요'},
    underdogs: {icon:'🐜', name:'잡패의 반란', desc:'2~6 카드의 공격력과 체력 +35%'},
    royal:     {icon:'👑', name:'왕실의 권위', desc:'J, Q, K, A 카드의 공격력 +3, 체력 +8'},
    lovers:    {icon:'💞', name:'짝꿍', desc:'같은 숫자를 가진 카드의 보너스가 2배가 돼요'},
    pocket:    {icon:'🎟️', name:'두둑한 주머니', desc:'토큰 +2, 라운드가 끝날 때마다 +1'},
    medic:     {icon:'💊', name:'응급 처치', desc:'내 체력을 즉시 12 회복해요'},
    compress:  {icon:'🗜️', name:'무늬 압축', desc:'무늬 효과가 1장 적게(2장·4장부터) 발동해요'},
    revenge:   {icon:'😡', name:'복수심', desc:'아군이 쓰러질 때마다 남은 아군 공격력 +2'},
    thorns:    {icon:'🌵', name:'가시 갑옷', desc:'공격받으면 상대에게 피해 2를 되돌려줘요'},
    stage:     {icon:'🎪', name:'넓은 무대', desc:'전장에 카드를 1장 더 놓아요 (최대 6장)'},
    cushion:   {icon:'🛟', name:'안전장치', desc:'라운드에서 질 때 받는 피해 -3'},
    wild:     {icon:'🤡', name:'조커의 장난', desc:'가장 많은 무늬를 1장 더 있는 것으로 계산해요 (플러시 포함)'},
    shortcut: {icon:'🪜', name:'지름길', desc:'숫자가 한 번 한 칸 비어도 스트레이트가 돼요'},
    blind:    {icon:'🕶️', name:'색맹', desc:'♥와 ♦, ♠와 ♣를 서로 같은 무늬로도 계산해요'},
    bottom:   {icon:'🤫', name:'밑장 빼기', desc:'라운드마다 첫 번째 다시 뽑기가 무료예요'},
    highcard: {icon:'✊', name:'하이카드의 반란', desc:'족보에 안 든 카드의 공격력과 체력이 30% 올라요'},
    vision:   {icon:'🔭', name:'넓은 시야', desc:'뽑을 때 선택지가 1장 늘어요'}
  };
  const rankName = r => ({11:'J', 12:'Q', 13:'K', 14:'A'}[r] || String(r));
  const capacity = (round, augments = []) =>
    Math.min(SLOTS, (round >= 5 ? 5 : round >= 3 ? 4 : 3) + (augments.includes('stage') ? 1 : 0));
  const boardCount = p => p.board.filter(Boolean).length;

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- 시너지와 족보 ---------- */
  function analyze(board, augments, table = []) {
    const mine = board.filter(Boolean);
    const cards = mine.concat(table);
    const normal = cards.filter(c => !c.k);
    const jokers = cards.filter(c => c.k === 'joker').length;
    const has = a => augments.includes(a);
    const raw = [0, 0, 0, 0];
    normal.forEach(c => raw[c.s]++);
    const counts = raw.slice();
    if (has('blind')) for (const [a, b] of [[0, 3], [1, 2]]) counts[a] = counts[b] = raw[a] + raw[b];
    const extra = jokers + (has('wild') && cards.length ? 1 : 0);
    if (extra) counts[counts.indexOf(Math.max(...counts))] += extra;
    const less = has('compress') ? 1 : 0;
    const tiers = counts.map(n => n >= 5 - less ? 2 : n >= 3 - less ? 1 : 0);
    const flush = counts.findIndex(n => n >= 6); // -1이면 없음

    const byRank = {};
    normal.forEach(c => byRank[c.r] = (byRank[c.r] || 0) + 1);
    const ranks = Object.keys(byRank).map(Number);
    // 스트레이트: 서로 다른 숫자 + 조커로 5칸 연속 (조커는 빈칸을 채워요)
    const runOf = (list, need) => {
      if (need <= 0) return true;
      const width = has('shortcut') ? 5 : 4;
      for (const arr of [list, list.map(r => r === 14 ? 1 : r)]) {
        const sorted = [...new Set(arr)].sort((a, b) => a - b);
        for (let i = 0; i + need <= sorted.length; i++)
          if (sorted[i + need - 1] - sorted[i] <= width) return true;
      }
      return false;
    };
    const need = 5 - jokers;
    const straight = runOf(ranks, need);
    // 스트레이트 플러시: 같은 무늬만으로 스트레이트 (조커 포함)
    const sf = [0, 1, 2, 3].some(s => raw[s] + jokers >= 5 && runOf(normal.filter(c => c.s === s).map(c => c.r), need));
    // 딜러 카드끼리만 맞은 묶음은 내 족보로 치지 않음 (조커는 숫자 묶음에 합류하지 않음)
    const held = new Set(mine.filter(c => !c.k).map(c => c.r));
    const groups = Object.keys(byRank).filter(r => held.has(Number(r))).map(r => byRank[r]);
    const pairs = groups.filter(n => n === 2).length, trips = groups.filter(n => n >= 3).length;
    const quad = groups.some(n => n >= 4);
    let rank = 0, names = [];
    if (quad) { rank = 7; names.push('포카드'); }
    else if (trips && (pairs || trips > 1)) { rank = 6; names.push('풀 하우스'); }
    else if (trips) { rank = 3; names.push('트리플'); }
    else if (pairs > 1) { rank = 2; names.push('투 페어'); }
    else if (pairs) { rank = 1; names.push('원 페어'); }
    if (straight && rank < 4) rank = 4;
    if (flush >= 0 && rank < 5) rank = 5;
    if (straight) names.push('스트레이트');
    if (flush >= 0) names.push('플러시');
    if (sf) { rank = 8; names.push('스트레이트 플러시'); }
    return {counts, tiers, flush, byRank, jokerRank:0, straight, names, rank};
  }

  const baseStats = c => c.k ? {hp:SPECIALS[c.k].hp, atk:SPECIALS[c.k].atk}
    : {hp:20 + Math.round(c.r * 1.6), atk:4 + Math.floor(c.r / 3)};

  /* ---------- 자동 전투 ---------- */
  function makeUnits(board, augments, side, info) {
    const has = a => augments.includes(a);
    const units = [];
    board.forEach((c, slot) => {
      if (!c) return;
      let {hp, atk} = baseStats(c);
      const same = c.k ? 0 : info.byRank[c.r];
      // 같은 숫자끼리의 보너스 + 족보 등급에 따른 팀 전체 보너스
      let boost = 1 + HAND_BONUS[info.rank];
      if (same >= 2) boost += (same >= 4 ? 0.6 : same === 3 ? 0.35 : 0.2) * (has('lovers') ? 2 : 1);
      if (has('highcard') && !c.k && same === 1 && info.rank < 4) boost += 0.3;
      if (has('underdogs') && !c.k && c.r <= 6) boost += 0.35;
      if (has('royal') && c.r >= 11) { hp += 8; atk += 3; }
      units.push({id:side * 10 + slot, side, slot, r:c.r, s:c.s, k:c.k || null,
        hp:Math.round(hp * boost * (has('ironwall') && slot < 3 ? 1.25 : 1)),
        atk:Math.round(atk * boost * (has('backline') && slot >= 3 ? 1.35 : 1)),
        hits:same >= 4 ? 2 : 1, splash:info.straight, special:c.r >= 11 ? c.r : 0,
        frozen:false, freezes:c.k === 'frost' ? 2 : 0});
    });
    return units;
  }

  function simulate(players, rng, table = [], stage = 1) {
    const info = players.map(p => analyze(p.board, p.augments, table));
    const teams = players.map((p, i) => makeUnits(p.board, p.augments, i, info[i]));
    const has = (i, a) => players[i].augments.includes(a);
    // J: 상대에게 있는 A, K, Q 특성 중 하나를 복사
    teams.forEach((team, i) => team.forEach(u => {
      if (u.r !== 11) return;
      u.special = [14, 13, 12].find(r => teams[1 - i].some(e => e.r === r)) || 0;
    }));
    // 플러시는 해당 무늬 효과를 두 배로
    const power = (i, suit) => {
      const flushed = info[i].flush === suit;
      return {tier:flushed ? 2 : info[i].tiers[suit], mult:flushed ? 2 : 1};
    };
    teams.forEach((team, i) => {
      const spade = power(i, 0), foeClub = power(1 - i, 3);
      const kings = team.filter(u => u.special === 13);
      for (const u of team) {
        u.atk += [0, 2, 5][spade.tier] * spade.mult;
        u.atk += kings.filter(k => k.s === u.s).length * 2;
        u.atk = Math.max(1, u.atk - [0, 1, 3][foeClub.tier] * foeClub.mult);
      }
    });
    // 거울: 복사하기 전의 능력치를 기준으로 (거울끼리 만나도 순서와 무관)
    const before = teams.flat().map(u => ({...u}));
    for (const u of teams.flat().filter(u => u.k === 'mirror')) {
      const foes = before.filter(f => f.side !== u.side);
      const t = foes.find(f => f.slot === u.slot % 3) || foes.find(f => f.slot % 3 === u.slot % 3)
        || foes.slice().sort((a, b) => b.atk - a.atk)[0];
      if (t) { u.hp = Math.max(u.hp, t.hp); u.atk = Math.max(u.atk, t.atk); }
    }
    teams.flat().forEach(u => u.max = u.hp);

    const start = teams.flat().map(u => ({...u}));
    const events = [];
    const revived = [false, false];
    const alive = i => teams[i].filter(u => u.hp > 0);
    const both = () => alive(0).length && alive(1).length;
    const heal = (u, amount) => {
      const gain = Math.min(Math.round(amount), u.max - u.hp);
      if (u.hp <= 0 || gain <= 0) return;
      u.hp += gain;
      events.push({type:'heal', to:u.id, amount:gain, hp:u.hp});
    };
    // 모든 피해는 여기를 거쳐야 사망 효과가 발동함
    function hurt(u, amount, type, from) {
      if (u.hp <= 0) return 0;
      const dealt = Math.min(u.hp, amount);
      u.hp -= dealt;
      events.push({type, to:u.id, from:from && from.id, amount, hp:u.hp});
      if (u.hp === 0) die(u);
      return dealt;
    }
    function die(u) {
      const i = u.side;
      if (has(i, 'phoenix') && !revived[i]) {
        revived[i] = true;
        u.hp = Math.ceil(u.max * 0.4);
        events.push({type:'revive', to:u.id, amount:u.hp, hp:u.hp});
        return;
      }
      if (has(i, 'revenge')) alive(i).forEach(a => {
        a.atk += 2;
        events.push({type:'buff', to:a.id, amount:2, hp:a.hp, atk:a.atk});
      });
      if (u.k === 'bomb') alive(1 - i).forEach(f => hurt(f, 12, 'boom', u));
    }
    const target = u => {
      const foes = alive(1 - u.side);
      if (u.k === 'sniper') return foes.slice().sort((a, b) => a.hp - b.hp)[0];
      const guards = foes.filter(f => f.k === 'guard');
      const front = foes.filter(f => f.slot < 3);
      const list = guards.length ? guards : front.length ? front : foes;
      const dist = f => Math.abs(f.slot % 3 - u.slot % 3);
      return list.slice().sort((a, b) => dist(a) - dist(b) || a.hp - b.hp)[0];
    };
    const strike = (u, t, amount) => {
      const dealt = hurt(t, amount, 'atk', u);
      const steal = (u.k === 'vamp' ? 1 : 0) + (has(u.side, 'leech') ? 0.25 : 0);
      if (steal) heal(u, dealt * steal);
      if (u.freezes > 0 && t.hp > 0 && !t.frozen) {
        u.freezes--; t.frozen = true;
        events.push({type:'freeze', to:t.id, hp:t.hp});
      }
      if (has(t.side, 'thorns')) hurt(u, 2, 'thorn', t);
    };

    for (let i = 0; i < 2; i++)
      if (has(i, 'volley')) alive(1 - i).forEach(f => hurt(f, 4, 'boom'));

    for (let cycle = 1; cycle <= 30 && both(); cycle++) {
      const order = teams.flat().filter(u => u.hp > 0)
        .map(u => ({u, key:(u.special === 14 ? 100 : 0) + (u.r || 10) + rng()}))
        .sort((a, b) => b.key - a.key);
      for (const {u} of order) {
        if (u.hp <= 0 || !both()) continue;
        if (u.frozen) { u.frozen = false; events.push({type:'skip', to:u.id, hp:u.hp}); continue; }
        for (let h = 0; h < u.hits && u.hp > 0; h++) {
          const t = target(u);
          if (!t) break;
          strike(u, t, u.atk);
          if (u.splash && u.hp > 0) { // 스트레이트: 다른 적에게 절반 피해
            const next = alive(1 - u.side).find(f => f !== t);
            if (next) strike(u, next, Math.ceil(u.atk / 2));
          }
        }
        if (u.hp > 0 && u.special === 12) heal(alive(u.side).sort((a, b) => a.hp / a.max - b.hp / b.max)[0], 5);
        if (u.hp > 0 && u.k === 'angel') alive(u.side).forEach(a => heal(a, 3));
      }
      for (let i = 0; i < 2; i++) {
        const heart = power(i, 1);
        if (heart.tier && both()) alive(i).forEach(u => heal(u, [0, 2, 5][heart.tier] * heart.mult));
      }
      // 전투가 길어지면 모두에게 점점 큰 피해 (끝나지 않는 전투 방지)
      if (cycle >= 6 && both())
        for (const u of teams.flat().filter(u => u.hp > 0)) hurt(u, (cycle - 5) * 3, 'storm');
    }
    const a = alive(0).length, b = alive(1).length;
    const winner = a && !b ? 0 : b && !a ? 1 : -1;
    let dmg = winner < 0 ? 0 : 2 + stage + alive(winner).length;
    if (winner >= 0 && has(1 - winner, 'cushion')) dmg = Math.max(1, dmg - 3);
    return {units:start, events, winner, damage:dmg, hands:info.map(x => x.names)};
  }

  /* ---------- 게임 진행 ---------- */
  // 스테이지 비중에 맞춰 덱에서 한 장
  function draw(g, noSpecial = false) {
    if (g.deck.length < 30) { g.deck = shuffle(g.deck.concat(g.discard), g.rng); g.discard = []; }
    const band = c => c.k || c.item ? 3 : c.r >= 11 ? 2 : c.r >= 7 ? 1 : 0;
    const odds = ODDS[Math.min(stageOf(Math.max(1, g.round)), ODDS.length) - 1];
    const pools = [0, 1, 2, 3].map(b => g.deck.filter(c => band(c) === b));
    const weights = pools.map((pool, b) => pool.length && !(noSpecial && b === 3) ? odds[b] : 0);
    let roll = g.rng() * weights.reduce((a, b) => a + b, 0), b = 0;
    while (b < 3 && (roll -= weights[b]) >= 0) b++;
    while (!weights[b]) b--;
    const card = pools[b][Math.floor(g.rng() * pools[b].length)];
    g.deck.splice(g.deck.indexOf(card), 1);
    return card;
  }
  function discard(g, owner, card) {
    g.discard.push(card);
    if (owner === null) return;
    g.log.push({owner, r:card.r, s:card.s, k:card.k});
    if (g.log.length > 12) g.log.shift();
  }
  function drawOffer(g, p) {
    let n = 3;
    if (p.augments.includes('vision')) n++;
    if (analyze(p.board, p.augments, g.table).tiers[2] === 2) n++; // ♦ 2단계
    p.offer = Array.from({length:n}, () => draw(g));
  }

  function create(rng = Math.random) {
    const deck = [];
    let n = 0;
    for (let copy = 0; copy < 2; copy++) {
      for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) deck.push({r, s, n:n++});
      for (const k of Object.keys(SPECIALS)) deck.push({r:0, s:-1, k, n:n++});
      for (const item of Object.keys(ITEMS)) deck.push({r:0, s:-1, item, n:n++});
    }
    const g = {rng, deck:shuffle(deck, rng), discard:[], log:[], notes:[], table:[], event:null, round:0, phase:'prep', battle:null, winner:null};
    g.players = [0, 1].map(() => ({hp:START_HP, tokens:START_TOKENS, board:Array(SLOTS).fill(null), augments:[], offer:[], augChoices:[],
      ready:false, freeUsed:false, picks:1, peek:[], items:[], choice:null, locked:[], seen:Array(SLOTS).fill(null), seenAugments:[]}));
    // 시작 카드 2장 (일반 카드)
    for (const p of g.players) for (const slot of [0, 1]) p.board[slot] = draw(g, true);
    nextRound(g);
    return g;
  }

  function nextRound(g) {
    g.round++;
    g.battle = null;
    g.notes = [];
    const newStage = turnOf(g.round) === 1;
    if (newStage) {
      g.table.forEach(c => discard(g, null, c));
      g.table = [];
    }
    g.table.push(draw(g, true)); // 딜러가 한 장 깔기
    g.event = g.round === 1 ? null : Object.keys(EVENTS)[Math.floor(g.rng() * Object.keys(EVENTS).length)];
    for (const p of g.players) {
      p.ready = false; p.freeUsed = false; p.offer = []; p.picks = 1; p.choice = null;
      if (newStage) p.locked = [];
      p.augChoices = newStage
        ? shuffle(Object.keys(AUGMENTS).filter(a => !p.augments.includes(a)), g.rng).slice(0, 3) : [];
      p.peek = g.event === 'sleight' ? [draw(g), draw(g)] : [];
    }
    if (g.event) g.phase = 'event'; else startPrep(g);
  }

  function startPrep(g) {
    g.phase = 'prep';
    for (const p of g.players) {
      p.ready = false;
      if (!p.augChoices.length) drawOffer(g, p); // 증강이 남았으면 고른 뒤 뽑기
    }
  }

  // 이벤트 선택 확인. 카드는 번호(id)로 기억해서, 그사이 바뀌면 불발 처리
  function readChoice(g, i, a) {
    const p = g.players[i], o = g.players[1 - i], choice = {};
    for (const key of EVENTS[g.event].need) {
      const v = a[key];
      if (!Number.isInteger(v) || v < 0) return null;
      const list = key === 'mine' ? p.board : key === 'theirs' ? o.board : key === 'table' ? g.table : p.peek;
      if (v >= list.length || !list[v]) return null;
      if (key === 'theirs' && o.locked.includes(list[v].n)) return null;
      choice[key] = v;
      choice[key + 'Id'] = list[v].n;
    }
    return choice;
  }

  const cardName = c => c.k ? SPECIALS[c.k].name : c.item ? ITEMS[c.item].name : rankName(c.r) + SUITS[c.s];

  // 두 사람의 선택을 체력이 낮은 사람부터 처리 (같으면 무작위)
  function resolveEvent(g) {
    const [a, b] = g.players.map(p => p.hp);
    const first = a < b ? 0 : b < a ? 1 : g.rng() < 0.5 ? 0 : 1;
    const type = g.event;
    for (const i of [first, 1 - first]) {
      const p = g.players[i], o = g.players[1 - i], c = p.choice;
      if (!c || c.pass) { g.notes.push({who:i, text:'이벤트를 넘겼어요'}); continue; }
      const same = (list, key) => c[key] === undefined || (list[c[key]] && list[c[key]].n === c[key + 'Id']);
      const blocked = c.theirs !== undefined && o.locked.includes(c.theirsId);
      // 교환·스틸은 내 금고 카드를 내놓는 것은 허용 (직접 고른 경우)
      if (blocked || !same(p.board, 'mine') || !same(o.board, 'theirs') || !same(g.table, 'table')) {
        g.notes.push({who:i, text:EVENTS[type].name + ' 불발! 대상 카드가 바뀌었어요'}); continue;
      }
      let text = EVENTS[type].name;
      if (type === 'steal') {
        const got = o.board[c.theirs];
        discard(g, i, p.board[c.mine]);
        p.board[c.mine] = got;
        o.board[c.theirs] = draw(g);
        text += ': ' + cardName(got) + ' 획득';
      } else if (type === 'swap') {
        const mine = p.board[c.mine], theirs = o.board[c.theirs];
        p.board[c.mine] = theirs; o.board[c.theirs] = mine;
        text += ': ' + cardName(mine) + ' ↔ ' + cardName(theirs);
      } else if (type === 'change') {
        const old = p.board[c.mine];
        p.board[c.mine] = draw(g);
        discard(g, i, old);
        text += ': ' + cardName(old) + ' → ' + cardName(p.board[c.mine]);
      } else if (type === 'sleight') {
        const got = p.peek.splice(c.index, 1)[0];
        discard(g, i, p.board[c.mine]);
        p.board[c.mine] = got;
        text += ' 사용';
      } else if (type === 'burn') {
        const old = g.table[c.table];
        g.table[c.table] = draw(g, true);
        discard(g, null, old);
        text += ': ' + cardName(old) + ' → ' + cardName(g.table[c.table]);
      } else if (type === 'vault') {
        p.locked.push(c.mineId);
        text += ': 카드 1장 보호';
      } else if (type === 'double') {
        p.picks = 2;
        text += ' 사용';
      }
      g.notes.push({who:i, text});
    }
    for (const p of g.players) {
      p.peek.forEach(c => discard(g, null, c)); p.peek = []; p.choice = null;
      p.seen = p.board.map(c => c && {...c}); // 이벤트로 바뀐 카드는 공개
    }
    startPrep(g);
  }

  function startBattle(g) {
    g.battle = simulate(g.players, g.rng, g.table, stageOf(g.round));
    g.phase = 'battle';
    const {winner, damage} = g.battle;
    g.players.forEach(p => { p.seen = p.board.map(c => c && {...c}); p.seenAugments = p.augments.slice(); p.ready = false; });
    if (winner >= 0) {
      const loser = g.players[1 - winner];
      loser.hp = Math.max(0, loser.hp - damage);
      loser.tokens = Math.min(MAX_TOKENS, loser.tokens + 1); // 패배 보상
      if (loser.hp === 0) g.winner = winner;
    }
    else { // 무승부는 둘 다 피해 3 (게임이 끝없이 이어지지 않도록)
      g.players.forEach(p => p.hp = Math.max(0, p.hp - 3));
      const [x, y] = g.players.map(p => p.hp);
      if (!x || !y) g.winner = !x && !y ? -1 : x ? 0 : 1;
    }
    for (const p of g.players)
      p.tokens = Math.min(MAX_TOKENS, p.tokens
        + (analyze(p.board, p.augments, g.table).tiers[2] ? 1 : 0) // ♦ 시너지
        + (p.augments.includes('pocket') ? 1 : 0));
  }

  // 플레이어의 행동. 규칙에 어긋나면 아무것도 바꾸지 않고 false.
  function act(g, i, a) {
    const p = g.players[i];
    if (!p || !a || a.round !== g.round) return false;
    const slotOk = s => Number.isInteger(s) && s >= 0 && s < SLOTS;
    if (g.phase === 'battle') {
      if (a.type !== 'next' || g.winner !== null || p.ready) return false;
      p.ready = true;
      if (g.players.every(q => q.ready)) nextRound(g);
      return true;
    }
    if (p.ready) return false;
    if (g.phase === 'event' && a.type !== 'augment') {
      if (a.type !== 'event' || p.augChoices.length) return false;
      const choice = a.pass ? {pass:true} : readChoice(g, i, a);
      if (!choice) return false;
      p.choice = choice; p.ready = true;
      if (g.players.every(q => q.ready)) resolveEvent(g);
      return true;
    }
    if (a.type === 'augment') {
      if (!p.augChoices.includes(a.id)) return false;
      p.augments.push(a.id); p.augChoices = [];
      if (a.id === 'medic') p.hp += 12;
      if (a.id === 'pocket') p.tokens = Math.min(MAX_TOKENS, p.tokens + 2);
      if (g.phase === 'prep') drawOffer(g, p);
    } else if (a.type === 'take') {
      const card = Number.isInteger(a.index) ? p.offer[a.index] : null;
      if (!card) return false;
      if (card.item) {
        if (p.items.length >= MAX_ITEMS) return false;
        p.items.push(card);
      } else {
        if (!slotOk(a.slot)) return false;
        const old = p.board[a.slot];
        if (!old && boardCount(p) >= capacity(g.round, p.augments)) return false;
        p.board[a.slot] = card;
        if (old) discard(g, i, old);
      }
      p.offer.splice(a.index, 1);
      if (--p.picks <= 0) { p.offer.forEach(c => discard(g, i, c)); p.offer = []; }
    } else if (a.type === 'item') {
      const item = Number.isInteger(a.index) ? p.items[a.index] : null;
      if (!item) return false;
      const o = g.players[1 - i], kind = item.item;
      const free = (owner, slot) => Number.isInteger(slot) && slot >= 0 && slot < SLOTS && owner.board[slot]
        && (owner === p || !owner.locked.includes(owner.board[slot].n)); // 금고 카드는 상대가 건드릴 수 없음
      const plain = (owner, slot) => free(owner, slot) && !owner.board[slot].k; // 숫자·문양이 있는 일반 카드
      const set = (owner, slot, change) => { owner.board[slot] = {...owner.board[slot], ...change}; };
      if (kind === 'trade') {
        if (!free(p, a.mine) || !free(o, a.theirs)) return false;
        [p.board[a.mine], o.board[a.theirs]] = [o.board[a.theirs], p.board[a.mine]];
      } else if (kind === 'curse') {
        if (!plain(o, a.theirs)) return false;
        set(o, a.theirs, {r:Math.max(2, o.board[a.theirs].r - 4)});
      } else if (kind === 'polish') {
        if (!plain(p, a.mine)) return false;
        set(p, a.mine, {r:Math.min(14, p.board[a.mine].r + 3)});
      } else if (kind === 'paint') {
        const mineTarget = a.mine !== undefined, owner = mineTarget ? p : o, slot = mineTarget ? a.mine : a.theirs;
        if ((mineTarget && a.theirs !== undefined) || !plain(owner, slot) || ![0, 1, 2, 3].includes(a.suit)) return false;
        set(owner, slot, {s:a.suit});
      } else return false;
      p.items.splice(a.index, 1);
      discard(g, null, item);
      g.notes.push({who:i, text:ITEMS[kind].icon + ' ' + ITEMS[kind].name + ' 사용'});
    } else if (a.type === 'skip') {
      if (!p.offer.length) return false;
      p.offer.forEach(c => discard(g, i, c)); p.offer = [];
    } else if (a.type === 'reroll') {
      const free = p.augments.includes('bottom') && !p.freeUsed;
      if (!p.offer.length || (!free && p.tokens < 1)) return false;
      if (free) p.freeUsed = true; else p.tokens--;
      p.offer.forEach(c => discard(g, i, c));
      drawOffer(g, p);
    } else if (a.type === 'move') {
      if (!slotOk(a.from) || !slotOk(a.to) || !p.board[a.from]) return false;
      [p.board[a.from], p.board[a.to]] = [p.board[a.to], p.board[a.from]];
    } else if (a.type === 'ready') {
      if (p.offer.length || p.augChoices.length) return false;
      p.ready = true;
      if (g.players.every(q => q.ready)) startBattle(g);
    } else return false;
    return true;
  }

  // 시간 초과: 남은 선택을 자동으로 처리 (현재 단계만)
  function timeout(g) {
    if (g.phase === 'battle') return;
    const round = g.round, phase = g.phase;
    g.players.forEach((p, i) => {
      if (g.phase !== phase) return;
      if (p.augChoices.length) act(g, i, {round, type:'augment', id:p.augChoices[0]});
      if (p.ready) return;
      if (phase === 'event') { act(g, i, {round, type:'event', pass:true}); return; }
      while (p.offer.length) {
        const empty = [1, 0, 2, 4, 3, 5].find(s => !p.board[s]);
        const ok = p.offer.map((c, k) => k).filter(k => p.offer[k].item ? p.items.length < MAX_ITEMS : boardCount(p) < capacity(round, p.augments));
        if (!ok.length) { act(g, i, {round, type:'skip'}); break; }
        const best = ok.reduce((b, k) => (p.offer[k].r || 10.5) > (p.offer[b].r || 10.5) ? k : b, ok[0]);
        act(g, i, {round, type:'take', index:best, slot:empty});
      }
      act(g, i, {round, type:'ready'});
    });
  }

  // 각 플레이어에게 보낼 화면 정보 (상대의 뽑은 카드는 보내지 않음)
  function view(g, i) {
    const p = g.players[i], o = g.players[1 - i];
    const b = g.battle;
    return {
      round:g.round, stage:stageOf(g.round), turn:turnOf(g.round), table:g.table, event:g.event,
      notes:g.notes.map(n => ({mine:n.who === i, text:n.text})), phase:g.phase, capacity:capacity(g.round, p.augments), deck:g.deck.length,
      winner:g.winner === null ? null : g.winner < 0 ? 'draw' : g.winner === i ? 'me' : 'foe',
      me:{hp:p.hp, tokens:p.tokens, board:p.board, augments:p.augments, offer:p.offer, augChoices:p.augChoices, ready:p.ready,
          free:p.augments.includes('bottom') && !p.freeUsed, picks:p.picks, peek:p.peek, locked:p.locked, items:p.items},
      foe:{locked:o.locked, itemCount:o.items.length, hp:o.hp, tokens:o.tokens, board:o.seen, augments:o.seenAugments, ready:o.ready},
      discards:g.log.map(d => ({mine:d.owner === i, r:d.r, s:d.s, k:d.k})),
      side:i, battle:b
    };
  }

  return {ITEMS, MAX_ITEMS, HAND_BONUS, EVENTS, ODDS, EVENT_SEC, STAGE_TURNS, SUITS, AUGMENTS, SPECIALS, baseStats, START_HP, PREP_SEC, rankName, capacity, analyze, simulate, create, act, timeout, view, startBattle};
})();
if (typeof module !== 'undefined') module.exports = Engine;
