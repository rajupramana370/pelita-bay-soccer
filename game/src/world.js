// The game's rules and state, with no drawing and no browser in it: two teams of five, the ball,
// physics, AI, tackles, passes, shots, goals, kickoffs and the match clock. step() advances one
// fixed step and returns what happened as bit flags, so the caller can react (sounds, announcements)
// without the world knowing about screens or sound. Nothing here allocates after createWorld returns.
import { BALL, GOAL, MATCH, PASS, PITCH, PLAYER, SHOOT, TACKLE, TEAMS } from './config.js';

export const EVENT_GOAL = 1;
export const EVENT_FULLTIME = 2;
export const EVENT_KICK = 4;
export const EVENT_TACKLE = 8;
export const EVENT_WHISTLE = 16;

export const TEAM_HOME = 0;
export const TEAM_AWAY = 1;

const ROLES = ['GK', 'DF', 'MF', 'MF', 'FW'];
const NUMBERS = [1, 4, 8, 10, 9];
/** Formation anchor for each role, as fractions across the pitch (home attacks to the right). */
const FORM = [
  { x: 0.045, y: 0.5 },
  { x: 0.22, y: 0.5 },
  { x: 0.42, y: 0.27 },
  { x: 0.42, y: 0.73 },
  { x: 0.60, y: 0.5 },
];
const PARTICLE_COUNT = 140;
const CONFETTI_COLORS = ['#ffd94d', '#0fb5a3', '#ff6b4a', '#f8f8f2', '#7ec8f7'];

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function distance(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function createWorld(random) {
  const players = [];
  for (let team = 0; team < 2; team += 1) {
    for (let index = 0; index < 5; index += 1) {
      players.push({
        team,
        index,
        role: ROLES[index],
        number: NUMBERS[index],
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        fx: team === TEAM_HOME ? 1 : -1,
        fy: 0,
        stamina: 100,
        tired: false,
        tackleCd: 0,
        shootCd: 0,
        dive: false,
      });
    }
  }
  const ball = { x: PITCH.cx, y: PITCH.cy, vx: 0, vy: 0 };
  const particles = [];
  for (let index = 0; index < PARTICLE_COUNT; index += 1) {
    particles.push({ active: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: '#ffffff', size: 5 });
  }
  const state = {
    players,
    ball,
    particles,
    scoreHome: 0,
    scoreAway: 0,
    elapsed: 0,
    phase: 'play',
    phaseTimer: 0,
    banner: null,
    kickoffTeam: TEAM_HOME,
    controlled: 4,
    lastTouch: TEAM_HOME,
    shotCharge: 0,
    charging: false,
    passCd: 0,
    switchTimer: 0,
    /** Seconds after a kickoff during which a held shoot button cannot charge a shot. */
    kickoffGrace: 0,
    /** Seconds after a shot or pass during which the ball flies past outfield players. */
    shotGrace: 0,
  };

  /** Formation spot for a role on a team, shifted toward the ball so the shape stays alive. */
  function formationPos(team, index) {
    const f = FORM[index];
    const x = team === TEAM_HOME
      ? PITCH.left + f.x * (PITCH.right - PITCH.left)
      : PITCH.right - f.x * (PITCH.right - PITCH.left);
    const y = PITCH.top + f.y * (PITCH.bottom - PITCH.top);
    const shiftX = clamp((ball.x - PITCH.cx) * 0.16, -70, 70);
    const shiftY = clamp((ball.y - PITCH.cy) * 0.22, -60, 60);
    return { x: clamp(x + shiftX, PITCH.left + 24, PITCH.right - 24), y: clamp(y + shiftY, PITCH.top + 24, PITCH.bottom - 24) };
  }

  function placeTeams() {
    for (const p of players) {
      const spot = formationPos(p.team, p.index);
      p.x = spot.x;
      p.y = spot.y;
      p.vx = 0;
      p.vy = 0;
      p.fx = p.team === TEAM_HOME ? 1 : -1;
      p.fy = 0;
      p.tackleCd = 0;
      p.shootCd = 0;
    }
  }

  function ballSpeed() {
    return Math.hypot(ball.vx, ball.vy);
  }

  function nearestPlayer(team, x, y, outfieldOnly) {
    let best = null;
    let bestDist = Infinity;
    for (const p of players) {
      if (p.team !== team) continue;
      if (outfieldOnly && p.role === 'GK') continue;
      const d = distance(p.x, p.y, x, y);
      if (d < bestDist) {
        bestDist = d;
        best = p;
      }
    }
    return best;
  }

  /** True when nobody has the ball under control: it is rolling free or nobody is near it. */
  function ballLoose() {
    if (ballSpeed() > BALL.trapSpeed) return true;
    for (const p of players) {
      if (distance(p.x, p.y, ball.x, ball.y) < PLAYER.radius + BALL.radius + 8) return false;
    }
    return true;
  }

  function spawnConfetti(x, y) {
    let spawned = 0;
    for (const part of particles) {
      if (part.active) continue;
      part.active = true;
      part.x = x + (random() - 0.5) * 30;
      part.y = y + (random() - 0.5) * 60;
      const angle = random() * Math.PI * 2;
      const speed = 120 + random() * 340;
      part.vx = Math.cos(angle) * speed;
      part.vy = Math.sin(angle) * speed - 160;
      part.maxLife = 1.4 + random() * 1.2;
      part.life = part.maxLife;
      part.color = CONFETTI_COLORS[Math.floor(random() * CONFETTI_COLORS.length)];
      part.size = 4 + random() * 5;
      spawned += 1;
      if (spawned >= 90) break;
    }
  }

  function updateParticles(dt) {
    for (const part of particles) {
      if (!part.active) continue;
      part.life -= dt;
      if (part.life <= 0) {
        part.active = false;
        continue;
      }
      part.vy += 320 * dt;
      part.x += part.vx * dt;
      part.y += part.vy * dt;
    }
  }

  function kickoff(team) {
    placeTeams();
    // The kicking team's forward stands just behind the ball at the centre spot.
    const dir = team === TEAM_HOME ? 1 : -1;
    const kicker = players[team * 5 + 4];
    kicker.x = PITCH.cx - dir * 30;
    kicker.y = PITCH.cy;
    ball.x = PITCH.cx;
    ball.y = PITCH.cy;
    ball.vx = 0;
    ball.vy = 0;
    state.phase = 'play';
    state.phaseTimer = 0;
    state.banner = null;
    state.kickoffTeam = team;
    state.lastTouch = team;
    state.shotCharge = 0;
    state.charging = false;
    state.passCd = 0;
    state.kickoffGrace = 0.5;
    state.controlled = team === TEAM_HOME ? 4 : 2;
  }

  function reset() {
    state.scoreHome = 0;
    state.scoreAway = 0;
    state.elapsed = 0;
    kickoff(TEAM_HOME);
  }

  function shoot(p, power, events) {
    const dir = p.team === TEAM_HOME ? 1 : -1;
    const goalX = dir === 1 ? PITCH.right : PITCH.left;
    // Aim at the far post from where the ball sits, with a little human error.
    const aimY = PITCH.cy + (ball.y < PITCH.cy ? GOAL.half * 0.75 : -GOAL.half * 0.75);
    const angle = Math.atan2(aimY - ball.y, goalX - ball.x) + (random() - 0.5) * 0.12;
    const speed = SHOOT.minSpeed + SHOOT.speedPerPower * power;
    ball.vx = Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    state.lastTouch = p.team;
    state.shotGrace = 0.12;
    p.shootCd = 1.4;
    return events | EVENT_KICK;
  }

  function passBall(p, targetPoint, events) {
    // Pick the teammate best placed to receive: most advanced, and in the aimed direction.
    let best = null;
    let bestScore = -Infinity;
    const dir = p.team === TEAM_HOME ? 1 : -1;
    const aimX = targetPoint ? targetPoint.x - p.x : dir;
    const aimY = targetPoint ? targetPoint.y - p.y : 0;
    const aimLen = Math.hypot(aimX, aimY) || 1;
    for (const mate of players) {
      if (mate.team !== p.team || mate === p) continue;
      const dx = mate.x - p.x;
      const dy = mate.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const alignment = (dx * aimX + dy * aimY) / (len * aimLen);
      const advance = dir * (mate.x - p.x);
      const score = alignment * 2 + advance / 300 - len / 900;
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    if (best === null) return events;
    const leadX = best.x + best.vx * 0.25;
    const leadY = best.y + best.vy * 0.25;
    const dx = leadX - ball.x;
    const dy = leadY - ball.y;
    const len = Math.hypot(dx, dy) || 1;
    ball.vx = (dx / len) * PASS.speed;
    ball.vy = (dy / len) * PASS.speed;
    state.lastTouch = p.team;
    state.shotGrace = 0.12;
    state.passCd = PASS.cooldown;
    return events | EVENT_KICK;
  }

  /** Where an AI player wants to be this step. The carrier dribbles at goal; the nearest */
  /** defender presses the ball; everyone else holds a shifted formation shape. */
  function aiTarget(p) {
    const dir = p.team === TEAM_HOME ? 1 : -1;
    const ownGoalX = dir === 1 ? PITCH.left : PITCH.right;
    const oppGoalX = dir === 1 ? PITCH.right : PITCH.left;
    if (p.role === 'GK') {
      const dGoal = distance(ball.x, ball.y, ownGoalX, PITCH.cy);
      const rushingIn = (ball.vx * -dir) > 120;
      // A hard shot in flight gets a dive at the point where it will cross the goal line.
      // The dive is a step behind a close-range shot, which is what makes shooting pay.
      if (ballSpeed() > 500 && rushingIn && dGoal < 300) {
        const t = (ownGoalX - ball.x) / ball.vx;
        // The keeper reads the shot's line but guesses the exact height: the dive
        // lands a little off, so a well-placed shot still beats it.
        const yCross = clamp(ball.y + ball.vy * t + (random() - 0.5) * 120, PITCH.cy - GOAL.half, PITCH.cy + GOAL.half);
        p.dive = true;
        return { x: ownGoalX + dir * 20, y: yCross };
      }
      p.dive = false;
      // Otherwise the keeper shades toward the ball but never perfectly: the far post stays open.
      let tx = ownGoalX + dir * 34;
      let ty = clamp(ball.y * 0.65 + PITCH.cy * 0.35, PITCH.cy - GOAL.half - 26, PITCH.cy + GOAL.half + 26);
      if (dGoal < 130 && (rushingIn || ballSpeed() < 150)) {
        tx = ball.x;
        ty = ball.y;
      }
      return { x: tx, y: ty };
    }
    const base = formationPos(p.team, p.index);
    const nearest = nearestPlayer(p.team, ball.x, ball.y, false);
    const isNearest = nearest === p;
    const carrier = nearestPlayer(state.lastTouch, ball.x, ball.y, false);
    const iAmCarrier = state.lastTouch === p.team && carrier === p
      && distance(p.x, p.y, ball.x, ball.y) < PLAYER.radius + BALL.radius + 10
      && ballSpeed() < BALL.trapSpeed;
    if (iAmCarrier) {
      // Dribble at the goal but swerve to the open side of the nearest defender.
      const presser = nearestPlayer(1 - p.team, ball.x, ball.y, false);
      let laneY = PITCH.cy + (ball.y - PITCH.cy) * 0.5;
      if (presser) {
        const side = presser.y >= ball.y ? -1 : 1;
        laneY = clamp(ball.y + side * 90, PITCH.top + 40, PITCH.bottom - 40);
      }
      return { x: oppGoalX - dir * 40, y: laneY };
    }
    if (state.lastTouch === p.team) {
      // Supporting run: push up the pitch, spread toward the ball's lane.
      return { x: clamp(base.x + dir * 80, PITCH.left + 24, PITCH.right - 24), y: base.y };
    }
    if (isNearest) {
      // Press the ball, cutting in front of its travel.
      return { x: ball.x + ball.vx * 0.15, y: ball.y + ball.vy * 0.15 };
    }
    // Second nearest marks the most advanced opponent, goal-side, instead of standing
    // in the shooting lane: the lane stays open and attacks can reach the box.
    const second = nearestPlayer(p.team, ball.x, ball.y, true);
    if (second === p) {
      let mark = null;
      let markDist = Infinity;
      for (const opp of players) {
        if (opp.team === 1 - p.team || opp.role === 'GK') continue;
        const d = Math.abs(opp.x - ownGoalX);
        if (d < markDist) {
          markDist = d;
          mark = opp;
        }
      }
      if (mark) return { x: clamp(mark.x - dir * 30, PITCH.left + 24, PITCH.right - 24), y: mark.y };
    }
    return { x: clamp(base.x - dir * 50, PITCH.left + 24, PITCH.right - 24), y: base.y };
  }

  /** Let the AI decide on a shot or a pass for a carrier it controls. Returns updated events. */
  function aiDecide(p, events) {
    // A keeper who smothers the ball clears it upfield at once, never dribbles.
    if (p.role === 'GK') return passBall(p, null, events);
    const dir = p.team === TEAM_HOME ? 1 : -1;
    const oppGoalX = dir === 1 ? PITCH.right : PITCH.left;
    const dGoal = distance(ball.x, ball.y, oppGoalX, PITCH.cy);
    const dBall = distance(p.x, p.y, ball.x, ball.y);
    if (dBall > PLAYER.radius + BALL.radius + 10 || ballSpeed() >= BALL.trapSpeed) return events;
    if (dGoal < SHOOT.range && p.shootCd <= 0) {
      return shoot(p, 0.75 + random() * 0.25, events);
    }
    const presser = nearestPlayer(1 - p.team, ball.x, ball.y, false);
    const pressDist = presser ? distance(presser.x, presser.y, ball.x, ball.y) : Infinity;
    // Hard-pressed inside 520: shoot first, ask later.
    if (pressDist < 36 && dGoal < 520 && p.shootCd <= 0) {
      return shoot(p, 0.9, events);
    }
    if (pressDist < 48 && state.passCd <= 0) {
      return passBall(p, null, events);
    }
    return events;
  }

  function scoreGoal(team, events) {
    if (team === TEAM_HOME) state.scoreHome += 1;
    else state.scoreAway += 1;
    state.phase = 'goal';
    state.phaseTimer = 2.6;
    state.banner = {
      text: 'GOAL!',
      sub: `${TEAMS[team].name} score!`,
      color: TEAMS[team].color,
    };
    state.kickoffTeam = 1 - team;
    state.lastTouch = 1 - team;
    spawnConfetti(team === TEAM_HOME ? PITCH.right - 12 : PITCH.left + 12, PITCH.cy);
    return events | EVENT_GOAL | EVENT_WHISTLE;
  }

  function movePlayer(p, tx, ty, dt, maxSpeed) {
    const dx = tx - p.x;
    const dy = ty - p.y;
    const len = Math.hypot(dx, dy);
    let wantX = 0;
    let wantY = 0;
    if (len > 6) {
      wantX = (dx / len) * maxSpeed;
      wantY = (dy / len) * maxSpeed;
    }
    p.vx += clamp(wantX - p.vx, -PLAYER.accel * dt, PLAYER.accel * dt);
    p.vy += clamp(wantY - p.vy, -PLAYER.accel * dt, PLAYER.accel * dt);
    p.x = clamp(p.x + p.vx * dt, PITCH.left + PLAYER.radius, PITCH.right - PLAYER.radius);
    p.y = clamp(p.y + p.vy * dt, PITCH.top + PLAYER.radius, PITCH.bottom - PLAYER.radius);
    const speed = Math.hypot(p.vx, p.vy);
    if (speed > 24) {
      p.fx = p.vx / speed;
      p.fy = p.vy / speed;
    }
  }

  /**
   * One fixed step. `ctrl` is { x, y, sprint, shoot, pass, passTarget, switchPlayer } for the
   * human-controlled player; with `demo` set the controlled player is AI-driven too (title backdrop).
   */
  function step(dt, ctrl, demo) {
    let events = 0;
    updateParticles(dt);
    if (state.phase === 'goal') {
      state.phaseTimer -= dt;
      if (state.phaseTimer <= 0) {
        state.banner = null;
        if (state.elapsed >= MATCH.duration) {
          state.phase = 'over';
          events |= EVENT_FULLTIME | EVENT_WHISTLE;
        } else {
          kickoff(state.kickoffTeam);
          events |= EVENT_WHISTLE;
        }
      }
      return events;
    }
    if (state.phase === 'over') return events;

    state.elapsed += dt;
    if (state.passCd > 0) state.passCd -= dt;
    if (state.shotGrace > 0) state.shotGrace -= dt;
    if (state.kickoffGrace > 0) state.kickoffGrace -= dt;
    for (const p of players) {
      if (p.tackleCd > 0) p.tackleCd -= dt;
      if (p.shootCd > 0) p.shootCd -= dt;
    }

    const controlled = players[state.controlled];

    // Manual switch: hand control to the next-nearest teammate to the ball.
    if (!demo && ctrl.switchPlayer) {
      const mates = players.filter((p) => p.team === TEAM_HOME && p.role !== 'GK')
        .sort((a, b) => distance(a.x, a.y, ball.x, ball.y) - distance(b.x, b.y, ball.x, ball.y));
      const currentRank = mates.indexOf(controlled);
      const next = mates[(currentRank + 1) % mates.length];
      if (next) state.controlled = players.indexOf(next);
    }

    // Auto-switch: control the carrier when we have the ball, the nearest chaser when we don't.
    // Never yank control while the ball is right at the current player's feet.
    state.switchTimer -= dt;
    if (state.switchTimer <= 0) {
      state.switchTimer = 0.4;
      const controlledNow = players[state.controlled];
      const ballAtFeet = distance(controlledNow.x, controlledNow.y, ball.x, ball.y) < 60;
      if (!ballAtFeet) {
        let want = state.controlled;
        if (state.lastTouch === TEAM_HOME && !ballLoose()) {
          const carrier = nearestPlayer(TEAM_HOME, ball.x, ball.y, true);
          if (carrier && distance(carrier.x, carrier.y, ball.x, ball.y) < 44) want = players.indexOf(carrier);
        } else {
          const chaser = nearestPlayer(TEAM_HOME, ball.x, ball.y, true);
          if (chaser) want = players.indexOf(chaser);
        }
        if (want !== state.controlled) state.controlled = want;
      }
    }

    const activeControlled = players[state.controlled];
    const dBall = distance(activeControlled.x, activeControlled.y, ball.x, ball.y);
    const nearBall = dBall < PLAYER.radius + BALL.radius + 12;
    const speedNow = ballSpeed();

    // Shot charging: hold Space while close to a controllable ball, release to shoot.
    // A fresh kickoff gives the kicker half a second before a held button can charge.
    if (!demo && ctrl.shoot && state.kickoffGrace <= 0 && nearBall && speedNow < BALL.trapSpeed) {
      state.charging = true;
      state.shotCharge = Math.min(1, state.shotCharge + dt / SHOOT.chargeSeconds);
    } else if (!demo && !ctrl.shoot && state.charging) {
      if (state.shotCharge > SHOOT.minPower && nearBall) events = shoot(activeControlled, state.shotCharge, events);
      state.charging = false;
      state.shotCharge = 0;
    } else if (!nearBall || speedNow >= BALL.trapSpeed) {
      state.charging = false;
      state.shotCharge = 0;
    }

    // Pass on X or a click, toward the clicked point when one was given.
    if (!demo && ctrl.pass && nearBall && speedNow < BALL.trapSpeed && state.passCd <= 0) {
      events = passBall(activeControlled, ctrl.passTarget || null, events);
    }

    // Stamina: sprinting drains it, everything else refills it.
    const sprinting = !demo && ctrl.sprint && !activeControlled.tired
      && Math.hypot(ctrl.x, ctrl.y) > 0.1 && activeControlled.stamina > 0;
    if (sprinting) {
      activeControlled.stamina = Math.max(0, activeControlled.stamina - PLAYER.staminaDrain * dt);
      if (activeControlled.stamina <= 0) activeControlled.tired = true;
    } else {
      activeControlled.stamina = Math.min(100, activeControlled.stamina + PLAYER.staminaRegen * dt);
      if (activeControlled.tired && activeControlled.stamina >= 30) activeControlled.tired = false;
    }

    // Move every player: the human one from input, the rest (and the human one in demo) from AI.
    for (const p of players) {
      const isControlled = p === activeControlled;
      const humanDriven = isControlled && !demo;
      let maxSpeed = p.role === 'GK' ? PLAYER.gkSpeed : PLAYER.speed;
      if (humanDriven) {
        const chargeSlow = state.charging ? 0.55 : 1;
        const sprintBoost = sprinting ? PLAYER.sprintMultiplier : 1;
        maxSpeed = (p.role === 'GK' ? PLAYER.gkSpeed : PLAYER.speed) * sprintBoost * chargeSlow;
        const len = Math.hypot(ctrl.x, ctrl.y) || 1;
        const wantX = (ctrl.x / len) * maxSpeed;
        const wantY = (ctrl.y / len) * maxSpeed;
        p.vx += clamp(wantX - p.vx, -PLAYER.accel * dt, PLAYER.accel * dt);
        p.vy += clamp(wantY - p.vy, -PLAYER.accel * dt, PLAYER.accel * dt);
        p.x = clamp(p.x + p.vx * dt, PITCH.left + PLAYER.radius, PITCH.right - PLAYER.radius);
        p.y = clamp(p.y + p.vy * dt, PITCH.top + PLAYER.radius, PITCH.bottom - PLAYER.radius);
        const speed = Math.hypot(p.vx, p.vy);
        if (speed > 24) {
          p.fx = p.vx / speed;
          p.fy = p.vy / speed;
        }
      } else {
        const target = aiTarget(p);
        const nearBall = distance(p.x, p.y, ball.x, ball.y) < PLAYER.radius + BALL.radius + 10;
        const isCarrier = state.lastTouch === p.team
          && nearestPlayer(p.team, ball.x, ball.y, false) === p
          && nearBall && ballSpeed() < BALL.trapSpeed;
        // A keeper smothers any slow ball at its feet, whoever touched it last.
        const gkSmother = p.role === 'GK' && nearBall && ballSpeed() < BALL.trapSpeed;
        const carrying = isCarrier || gkSmother;
        if (carrying) maxSpeed = PLAYER.carrierSpeed;
        if (p.role === 'GK' && p.dive) maxSpeed = 220;
        movePlayer(p, target.x, target.y, dt, maxSpeed);
        if (carrying) events = aiDecide(p, events);
      }
    }

    // Players never stand inside each other: push overlapping pairs apart.
    for (let i = 0; i < players.length; i += 1) {
      for (let j = i + 1; j < players.length; j += 1) {
        const a = players[i];
        const b = players[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        const min = PLAYER.radius * 2 - 4;
        if (d > 0.01 && d < min) {
          const push = (min - d) / 2;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }

    // Ball physics: friction, then the pitch edges (a goal mouth is open, the rest bounces).
    const damp = Math.exp(-BALL.friction * dt);
    ball.vx *= damp;
    ball.vy *= damp;
    if (ballSpeed() < BALL.stopSpeed) {
      ball.vx = 0;
      ball.vy = 0;
    }
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    if (ball.y - BALL.radius < PITCH.top) {
      ball.y = PITCH.top + BALL.radius;
      ball.vy = Math.abs(ball.vy) * 0.55;
    }
    if (ball.y + BALL.radius > PITCH.bottom) {
      ball.y = PITCH.bottom - BALL.radius;
      ball.vy = -Math.abs(ball.vy) * 0.55;
    }
    // The goal line: inside the mouth the ball sails on until its centre crosses for a goal;
    // outside the mouth the line is a wall and the ball bounces off it.
    if (ball.x - BALL.radius < PITCH.left) {
      if (Math.abs(ball.y - PITCH.cy) < GOAL.half) {
        if (ball.x < PITCH.left) {
          events = scoreGoal(TEAM_AWAY, events);
          return events;
        }
      } else {
        ball.x = PITCH.left + BALL.radius;
        ball.vx = Math.abs(ball.vx) * 0.55;
      }
    }
    if (ball.x + BALL.radius > PITCH.right) {
      if (Math.abs(ball.y - PITCH.cy) < GOAL.half) {
        if (ball.x > PITCH.right) {
          events = scoreGoal(TEAM_HOME, events);
          return events;
        }
      } else {
        ball.x = PITCH.right - BALL.radius;
        ball.vx = -Math.abs(ball.vx) * 0.55;
      }
    }

    // Ball meets player: a soft bounce that traps slow balls and blocks fast ones, plus tackles.
    // Just after a shot or pass the ball flies past outfield players; only the keeper can stop it.
    for (const p of players) {
      if (state.shotGrace > 0 && p.role !== 'GK') continue;
      const dx = ball.x - p.x;
      const dy = ball.y - p.y;
      const d = Math.hypot(dx, dy);
      const min = PLAYER.radius + BALL.radius;
      if (d >= min || d < 0.01) continue;
      const nx = dx / d;
      const ny = dy / d;
      ball.x = p.x + nx * min;
      ball.y = p.y + ny * min;
      const speedBefore = ballSpeed();
      const rvx = ball.vx - p.vx;
      const rvy = ball.vy - p.vy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        // A teammate traps a pass dead; anything else bounces off (slow ball softly, fast ball hard).
        const isTeammate = p.team === state.lastTouch;
        const restitution = speedBefore < 200 ? 0.15 : isTeammate && speedBefore < 500 ? 0.05 : 0.55;
        ball.vx -= (1 + restitution) * vn * nx;
        ball.vy -= (1 + restitution) * vn * ny;
        ball.vx += p.vx * 0.25;
        ball.vy += p.vy * 0.25;
        const clamped = Math.min(BALL.maxSpeed, ballSpeed());
        const current = ballSpeed();
        if (current > 0) {
          ball.vx = (ball.vx / current) * clamped;
          ball.vy = (ball.vy / current) * clamped;
        }
      }
      // A defender arriving at a controlled ball tries to steal it. A tackle is a gamble:
      // won, the ball is poked upfield and possession flips; lost, the defender is beaten
      // and out of the play for a moment while the carrier runs on.
      if (p.tackleCd <= 0 && state.lastTouch !== p.team && speedBefore < TACKLE.stealSpeed) {
        if (random() < TACKLE.success) {
          const dir = p.team === TEAM_HOME ? 1 : -1;
          // A won tackle clears the ball hard upfield, so the new carrier gets a head start.
          ball.vx = dir * 430 + (random() - 0.5) * 200;
          ball.vy = (random() - 0.5) * 200;
          state.lastTouch = p.team;
          p.tackleCd = TACKLE.cooldown;
          events |= EVENT_TACKLE | EVENT_KICK;
        } else {
          ball.vx += (random() - 0.5) * 120;
          ball.vy += (random() - 0.5) * 120;
          p.tackleCd = TACKLE.failCooldown;
          events |= EVENT_TACKLE;
        }
      } else if (speedBefore < BALL.trapSpeed) {
        state.lastTouch = p.team;
      }
    }

    // Full time: the whistle blows as soon as the clock reaches 90 minutes.
    if (state.elapsed >= MATCH.duration) {
      state.phase = 'over';
      events |= EVENT_FULLTIME | EVENT_WHISTLE;
    }
    return events;
  }

  reset();
  return { state, reset, step };
}
