'use strict';
// 게임 규칙. 방장 기기에서만 실행되며 화면 코드와 분리되어 있습니다.
const Engine = (() => {
  const SUITS = ['♠', '♥', '♦', '♣'];
  const START_HP = 40, SLOTS = 6, START_TOKENS = 2, MAX_TOKENS = 5, PREP_SEC = 45;
  const AUGMENT_ROUNDS = [2, 5];
  const AUGMENTS = {
    wild:     {name:'조커의 장난', desc:'가장 많은 무늬를 1장 더 있는 것으로 계산해요 (플러시 포함)'},
    shortcut: {name:'지름길', desc:'숫자가 한 번 한 칸 비어도 스트레이트가 돼요'},
    blind:    {name:'색맹', desc:'♥와 ♦, ♠와 ♣를 서로 같은 무늬로도 계산해요'},
    bottom:   {name:'밑장 빼기', desc:'라운드마다 첫 번째 다시 뽑기가 무료예요'},
    highcard: {name:'하이카드의 반란', desc:'족보에 안 든 카드의 공격력과 체력이 30% 올라요'},
    vision:   {name:'넓은 시야', desc:'뽑을 때 선택지가 1장 늘어요'}
  };
  const rankName = r => ({11:'J', 12:'Q', 13:'K', 14:'A'}[r] || String(r));
  const capacity = round => round >= 5 ? 5 : round >= 3 ? 4 : 3;
  const boardCount = p => p.board.filter(Boolean).length;

  function shuffle(a, rng) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- 시너지와 족보 ---------- */
  function analyze(board, augments) {
    const cards = board.filter(Boolean);
    const has = a => augments.includes(a);
    const raw = [0, 0, 0, 0];
    cards.forEach(c => raw[c.s]++);
    const counts = raw.slice();
    if (has('blind')) for (const [a, b] of [[0, 3], [1, 2]]) counts[a] = counts[b] = raw[a] + raw[b];
    if (has('wild') && cards.length) {
      const best = Math.max(...counts);
      counts[counts.indexOf(best)]++;
    }
    const tiers = counts.map(n => n >= 4 ? 2 : n >= 2 ? 1 : 0);
    const flush = counts.findIndex(n => n >= 5); // -1이면 없음

    const byRank = {};
    cards.forEach(c => byRank[c.r] = (byRank[c.r] || 0) + 1);
    let straight = false;
    const ranks = Object.keys(byRank).map(Number);
    if (cards.length === 5 && ranks.length === 5) {
      for (const list of [ranks, ranks.map(r => r === 14 ? 1 : r)]) {
        const sorted = list.slice().sort((a, b) => a - b);
        const gaps = sorted[4] - sorted[0] - 4;
        if (gaps === 0 || (has('shortcut') && gaps === 1)) straight = true;
      }
    }
    const names = [];
    const groups = Object.values(byRank);
    const pairs = groups.filter(n => n === 2).length, trips = groups.filter(n => n >= 3).length;
    if (trips) names.push(groups.includes(4) ? '포카드' : pairs ? '풀 하우스' : '트리플');
    else if (pairs) names.push(pairs > 1 ? '투 페어' : '원 페어');
    if (straight) names.push('스트레이트');
    if (flush >= 0) names.push('플러시');
    return {counts, tiers, flush, byRank, straight, names};
  }

  /* ---------- 자동 전투 ---------- */
  function makeUnits(board, augments, side, info) {
    const units = [];
    board.forEach((c, slot) => {
      if (!c) return;
      let hp = 14 + c.r * 2, atk = 3 + Math.floor(c.r / 2);
      const same = info.byRank[c.r];
      let boost = 1;
      if (same >= 2) boost += 0.4;
      if (augments.includes('highcard') && same === 1 && !info.straight && info.flush < 0) boost += 0.3;
      if (info.flush >= 0) boost += 0.2;
      units.push({id:side * 10 + slot, side, slot, r:c.r, s:c.s,
        hp:Math.round(hp * boost), atk:Math.round(atk * boost),
        hits:same >= 3 ? 2 : 1, splash:info.straight, special:[11, 12, 13, 14].includes(c.r) ? c.r : 0});
    });
    return units;
  }

  function simulate(players, rng) {
    const info = players.map(p => analyze(p.board, p.augments));
    const teams = players.map((p, i) => makeUnits(p.board, p.augments, i, info[i]));
    // J: 상대에게 있는 A, K, Q 특성 중 하나를 복사
    teams.forEach((team, i) => team.forEach(u => {
      if (u.r !== 11) return;
      u.special = [14, 13, 12].find(r => teams[1 - i].some(e => e.r === r)) || 0;
    }));
    // 플러시는 해당 무늬 효과를 두 배로
    const power = (i, suit) => {
      const f = info[i].flush;
      const flushed = f === suit;
      return {tier:flushed ? 2 : info[i].tiers[suit], mult:flushed ? 2 : 1};
    };
    teams.forEach((team, i) => {
      const spade = power(i, 0), foeClub = power(1 - i, 3);
      const kings = team.filter(u => u.special === 13);
      for (const u of team) {
        u.atk += [0, 2, 5][spade.tier] * spade.mult;
        u.atk += kings.filter(k => k.s === u.s).length * 2;
        u.atk = Math.max(1, u.atk - [0, 1, 3][foeClub.tier] * foeClub.mult);
        u.max = u.hp;
      }
    });
    const start = teams.flat().map(u => ({...u}));
    const events = [];
    const alive = i => teams[i].filter(u => u.hp > 0);
    const target = u => {
      const foes = alive(1 - u.side);
      const front = foes.filter(f => f.slot < 3);
      const list = front.length ? front : foes;
      const dist = f => Math.abs(f.slot % 3 - u.slot % 3);
      return list.slice().sort((a, b) => dist(a) - dist(b) || a.hp - b.hp)[0];
    };
    const damage = (from, to, amount) => {
      to.hp = Math.max(0, to.hp - amount);
      events.push({type:'atk', from:from.id, to:to.id, amount, hp:to.hp});
    };
    const heal = (u, amount) => {
      const gain = Math.min(amount, u.max - u.hp);
      if (u.hp <= 0 || gain <= 0) return;
      u.hp += gain;
      events.push({type:'heal', to:u.id, amount:gain, hp:u.hp});
    };

    for (let cycle = 1; cycle <= 30 && alive(0).length && alive(1).length; cycle++) {
      const order = teams.flat().filter(u => u.hp > 0)
        .map(u => ({u, key:(u.special === 14 ? 100 : 0) + u.r + rng()}))
        .sort((a, b) => b.key - a.key);
      for (const {u} of order) {
        for (let h = 0; h < u.hits && u.hp > 0; h++) {
          const t = target(u);
          if (!t) break;
          damage(u, t, u.atk);
          if (u.splash) { // 스트레이트: 다음 적에게 절반 피해
            const next = target(u);
            if (next && next !== t) damage(u, next, Math.ceil(u.atk / 2));
          }
        }
        if (u.hp > 0 && u.special === 12) {
          const hurt = alive(u.side).sort((a, b) => a.hp / a.max - b.hp / b.max)[0];
          heal(hurt, 5);
        }
      }
      for (let i = 0; i < 2; i++) {
        const heart = power(i, 1);
        if (heart.tier && alive(0).length && alive(1).length)
          alive(i).forEach(u => heal(u, [0, 2, 5][heart.tier] * heart.mult));
      }
      // 전투가 길어지면 모두에게 점점 큰 피해 (끝나지 않는 전투 방지)
      if (cycle >= 6 && alive(0).length && alive(1).length) {
        for (const u of teams.flat().filter(u => u.hp > 0)) {
          u.hp = Math.max(0, u.hp - (cycle - 5) * 3);
          events.push({type:'storm', to:u.id, amount:(cycle - 5) * 3, hp:u.hp});
        }
      }
    }
    const a = alive(0).length, b = alive(1).length;
    const winner = a && !b ? 0 : b && !a ? 1 : -1;
    const dmg = winner < 0 ? 0 : 3 + 2 * alive(winner).length;
    return {units:start, events, winner, damage:dmg, hands:info.map(x => x.names)};
  }

  /* ---------- 게임 진행 ---------- */
  function draw(g) {
    if (!g.deck.length) { g.deck = shuffle(g.discard, g.rng); g.discard = []; }
    return g.deck.pop();
  }
  function discard(g, owner, card) {
    g.discard.push(card);
    g.log.push({owner, r:card.r, s:card.s});
    if (g.log.length > 12) g.log.shift();
  }
  function drawOffer(g, p) {
    let n = 3;
    if (p.augments.includes('vision')) n++;
    if (analyze(p.board, p.augments).tiers[2] === 2) n++; // ♦ 4장
    p.offer = Array.from({length:n}, () => draw(g));
  }

  function create(rng = Math.random) {
    const deck = [];
    for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) deck.push({r, s});
    const g = {rng, deck:shuffle(deck, rng), discard:[], log:[], round:0, phase:'prep', battle:null, winner:null};
    g.players = [0, 1].map(() => {
      const board = Array(SLOTS).fill(null);
      board[1] = draw(g);
      return {hp:START_HP, tokens:START_TOKENS, board, augments:[], offer:[], augChoices:[], ready:false, freeUsed:false, seen:Array(SLOTS).fill(null), seenAugments:[]};
    });
    nextRound(g);
    return g;
  }

  function nextRound(g) {
    g.round++;
    g.phase = 'prep';
    g.battle = null;
    for (const p of g.players) {
      p.ready = false; p.freeUsed = false;
      p.augChoices = AUGMENT_ROUNDS.includes(g.round)
        ? shuffle(Object.keys(AUGMENTS).filter(a => !p.augments.includes(a)), g.rng).slice(0, 3) : [];
      if (!p.augChoices.length) drawOffer(g, p); else p.offer = []; // 증강을 먼저 고른 뒤 뽑기
    }
  }

  function startBattle(g) {
    g.battle = simulate(g.players, g.rng);
    g.phase = 'battle';
    const {winner, damage} = g.battle;
    g.players.forEach(p => { p.seen = p.board.map(c => c && {...c}); p.seenAugments = p.augments.slice(); p.ready = false; });
    if (winner >= 0) {
      const loser = g.players[1 - winner];
      loser.hp = Math.max(0, loser.hp - damage);
      loser.tokens = Math.min(MAX_TOKENS, loser.tokens + 1); // 패배 보상
      if (loser.hp === 0) g.winner = winner;
    }
    for (const p of g.players)
      if (analyze(p.board, p.augments).tiers[2]) p.tokens = Math.min(MAX_TOKENS, p.tokens + 1); // ♦ 시너지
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
    if (a.type === 'augment') {
      if (!p.augChoices.includes(a.id)) return false;
      p.augments.push(a.id); p.augChoices = []; drawOffer(g, p);
    } else if (a.type === 'take') {
      const card = Number.isInteger(a.index) ? p.offer[a.index] : null;
      if (!card || !slotOk(a.slot)) return false;
      const old = p.board[a.slot];
      if (!old && boardCount(p) >= capacity(g.round)) return false;
      p.board[a.slot] = card;
      if (old) discard(g, i, old);
      p.offer.forEach((c, k) => { if (k !== a.index) discard(g, i, c); });
      p.offer = [];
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

  // 시간 초과: 남은 선택을 자동으로 처리
  function timeout(g) {
    if (g.phase !== 'prep') return;
    const round = g.round;
    g.players.forEach((p, i) => {
      if (g.phase !== 'prep' || p.ready) return;
      if (p.augChoices.length) act(g, i, {round, type:'augment', id:p.augChoices[0]});
      if (p.offer.length) {
        const empty = [1, 0, 2, 4, 3, 5].find(s => !p.board[s]);
        const best = p.offer.reduce((b, c, k) => c.r > p.offer[b].r ? k : b, 0);
        if (boardCount(p) < capacity(round)) act(g, i, {round, type:'take', index:best, slot:empty});
        else act(g, i, {round, type:'skip'});
      }
      act(g, i, {round, type:'ready'});
    });
  }

  // 각 플레이어에게 보낼 화면 정보 (상대의 뽑은 카드는 보내지 않음)
  function view(g, i) {
    const p = g.players[i], o = g.players[1 - i];
    const b = g.battle;
    return {
      round:g.round, phase:g.phase, capacity:capacity(g.round), deck:g.deck.length,
      winner:g.winner === null ? null : g.winner === i ? 'me' : 'foe',
      me:{hp:p.hp, tokens:p.tokens, board:p.board, augments:p.augments, offer:p.offer, augChoices:p.augChoices, ready:p.ready,
          free:p.augments.includes('bottom') && !p.freeUsed},
      foe:{hp:o.hp, tokens:o.tokens, board:o.seen, augments:o.seenAugments, ready:o.ready},
      discards:g.log.map(d => ({mine:d.owner === i, r:d.r, s:d.s})),
      side:i, battle:b
    };
  }

  return {SUITS, AUGMENTS, START_HP, PREP_SEC, rankName, capacity, analyze, simulate, create, act, timeout, view, startBattle};
})();
if (typeof module !== 'undefined') module.exports = Engine;
