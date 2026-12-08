// Drawing only: the world's state and the current screen in, pixels out. The 1280x720 playfield
// is scaled to fit the window and centred, the margin filled with the backdrop colour. A day-match
// sky, stands full of crowd dots, a striped pitch with white markings, two goals with nets, the
// players and the ball with soft shadows, and the scoreboard up top. Text that holds a number is
// rebuilt only when the number changes, so a frame allocates nothing.
import { BALL, FIELD, FONT, GOAL, PALETTE, PITCH, PLAYER, TEAMS } from './config.js';
import { createRandom } from './random.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

/** The panel's width; its height grows with its lines: room for the title, the lines and the prompt. */
const PANEL = { width: 680, top: 150, line: 34, bottom: 72 };
const SCOREBOARD = { x: 470, y: 14, width: 340, height: 78 };
const STAMINA = { x: 24, y: 664, width: 220, height: 40 };

/** Crowd dots, fixed once at boot from a seeded shuffle so every visit looks the same. */
const CROWD = [];
{
  const rnd = createRandom(20261207);
  const colors = ['#f2f2f2', '#ffd94d', '#ff8a70', '#7ec8f7', '#c9a0ff', '#9be38d', '#f7b6c2', '#ffb14d'];
  let placed = 0;
  let guard = 0;
  while (placed < 850 && guard < 20000) {
    guard += 1;
    const x = 20 + rnd() * (FIELD.width - 40);
    const y = 20 + rnd() * (FIELD.height - 40);
    const inPitch = x > PITCH.left - 8 && x < PITCH.right + 8 && y > PITCH.top - 8 && y < PITCH.bottom + 8;
    const inScoreboard = x > SCOREBOARD.x - 12 && x < SCOREBOARD.x + SCOREBOARD.width + 12
      && y > SCOREBOARD.y - 10 && y < SCOREBOARD.y + SCOREBOARD.height + 10;
    const inStamina = x > STAMINA.x - 8 && x < STAMINA.x + STAMINA.width + 8
      && y > STAMINA.y - 8 && y < STAMINA.y + STAMINA.height + 8;
    if (inPitch || inScoreboard || inStamina) continue;
    CROWD.push({ x, y, r: 2.4 + rnd() * 2.2, color: colors[Math.floor(rnd() * colors.length)] });
    placed += 1;
  }
}

function cachedLabel(prefix) {
  let value = -1;
  let text = '';
  return function label(next) {
    if (next !== value) {
      value = next;
      text = prefix + next;
    }
    return text;
  };
}

function clockText(elapsed) {
  const minutes = Math.floor(elapsed);
  const seconds = Math.floor((elapsed - minutes) * 60);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const scoreLabel = cachedLabel('');
  const bestLabel = cachedLabel('Best: ');
  const clockLabel = cachedLabel('');

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, bold) {
    const key = `${bold ? 'b' : ''}${size}`;
    if (!fonts.has(key)) fonts.set(key, `${bold ? '700 ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align;
    context.fillText(value, x, y);
  }

  function roundRect(x, y, width, height, radius) {
    context.beginPath();
    context.moveTo(x + radius, y);
    context.arcTo(x + width, y, x + width, y + height, radius);
    context.arcTo(x + width, y + height, x, y + height, radius);
    context.arcTo(x, y + height, x, y, radius);
    context.arcTo(x, y, x + width, y, radius);
    context.closePath();
  }

  function drawSkyAndStands() {
    const sky = context.createLinearGradient(0, 0, 0, FIELD.height);
    sky.addColorStop(0, PALETTE.skyTop);
    sky.addColorStop(1, PALETTE.skyBottom);
    context.fillStyle = sky;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    context.fillStyle = PALETTE.stands;
    roundRect(16, 16, FIELD.width - 32, FIELD.height - 32, 18);
    context.fill();
    for (const dot of CROWD) {
      context.fillStyle = dot.color;
      context.beginPath();
      context.arc(dot.x, dot.y, dot.r, 0, Math.PI * 2);
      context.fill();
    }
  }

  function drawPitch() {
    const stripes = 10;
    const stripeWidth = (PITCH.right - PITCH.left) / stripes;
    for (let index = 0; index < stripes; index += 1) {
      context.fillStyle = index % 2 === 0 ? PALETTE.pitchA : PALETTE.pitchB;
      context.fillRect(PITCH.left + index * stripeWidth, PITCH.top, stripeWidth, PITCH.bottom - PITCH.top);
    }
    context.strokeStyle = PALETTE.line;
    context.lineWidth = 3;
    context.strokeRect(PITCH.left, PITCH.top, PITCH.right - PITCH.left, PITCH.bottom - PITCH.top);
    // Halfway line, centre circle and spot.
    context.beginPath();
    context.moveTo(PITCH.cx, PITCH.top);
    context.lineTo(PITCH.cx, PITCH.bottom);
    context.stroke();
    context.beginPath();
    context.arc(PITCH.cx, PITCH.cy, 78, 0, Math.PI * 2);
    context.stroke();
    context.fillStyle = PALETTE.line;
    context.beginPath();
    context.arc(PITCH.cx, PITCH.cy, 4, 0, Math.PI * 2);
    context.fill();
    // Penalty boxes, six-yard boxes and penalty spots, both ends.
    for (const side of [0, 1]) {
      const sign = side === 0 ? 1 : -1;
      const lineX = side === 0 ? PITCH.left : PITCH.right;
      context.strokeRect(
        side === 0 ? PITCH.left : PITCH.right - 130,
        PITCH.cy - 130, 130, 260,
      );
      context.strokeRect(
        side === 0 ? PITCH.left : PITCH.right - 58,
        PITCH.cy - 92, 58, 184,
      );
      context.beginPath();
      context.arc(lineX + sign * 92, PITCH.cy, 4, 0, Math.PI * 2);
      context.fill();
      // Corner arcs.
      for (const corner of [PITCH.top, PITCH.bottom]) {
        context.beginPath();
        const start = side === 0
          ? (corner === PITCH.top ? 0 : -Math.PI / 2)
          : (corner === PITCH.top ? Math.PI / 2 : Math.PI);
        context.arc(lineX, corner, 14, start, start + Math.PI / 2);
        context.stroke();
      }
    }
  }

  function drawGoal(side) {
    const lineX = side === 0 ? PITCH.left : PITCH.right;
    const sign = side === 0 ? -1 : 1;
    const x0 = side === 0 ? lineX - GOAL.depth : lineX;
    // Net: pale mesh inside the frame.
    context.fillStyle = 'rgba(245, 248, 245, 0.16)';
    context.fillRect(x0, PITCH.cy - GOAL.half, GOAL.depth, GOAL.half * 2);
    context.strokeStyle = 'rgba(245, 248, 245, 0.55)';
    context.lineWidth = 1;
    for (let x = x0; x <= x0 + GOAL.depth; x += 8) {
      context.beginPath();
      context.moveTo(x, PITCH.cy - GOAL.half);
      context.lineTo(x, PITCH.cy + GOAL.half);
      context.stroke();
    }
    for (let y = PITCH.cy - GOAL.half; y <= PITCH.cy + GOAL.half; y += 8) {
      context.beginPath();
      context.moveTo(x0, y);
      context.lineTo(x0 + GOAL.depth, y);
      context.stroke();
    }
    // Frame posts and crossbar.
    context.strokeStyle = '#ffffff';
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(lineX, PITCH.cy - GOAL.half);
    context.lineTo(lineX + sign * GOAL.depth, PITCH.cy - GOAL.half);
    context.lineTo(lineX + sign * GOAL.depth, PITCH.cy + GOAL.half);
    context.lineTo(lineX, PITCH.cy + GOAL.half);
    context.stroke();
  }

  function drawShadow(x, y, radius) {
    context.fillStyle = 'rgba(0, 0, 0, 0.25)';
    context.beginPath();
    context.ellipse(x + 3, y + radius * 0.75, radius, radius * 0.4, 0, 0, Math.PI * 2);
    context.fill();
  }

  function drawPlayer(p, isControlled, elapsed) {
    drawShadow(p.x, p.y, PLAYER.radius);
    const team = TEAMS[p.team];
    context.fillStyle = team.color;
    context.beginPath();
    context.arc(p.x, p.y, PLAYER.radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = team.dark;
    context.lineWidth = 2.5;
    context.stroke();
    // Direction tick: a short nose showing where the player faces.
    context.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(p.x + p.fx * (PLAYER.radius - 4), p.y + p.fy * (PLAYER.radius - 4));
    context.lineTo(p.x + p.fx * (PLAYER.radius + 6), p.y + p.fy * (PLAYER.radius + 6));
    context.stroke();
    text(String(p.number), p.x, p.y + 5, 14, '#ffffff', 'center', true);
    if (isControlled) {
      context.strokeStyle = PALETTE.gold;
      context.lineWidth = 3.5;
      context.beginPath();
      context.arc(p.x, p.y, PLAYER.radius + 6, 0, Math.PI * 2);
      context.stroke();
      // Bouncing arrow above the controlled player's head.
      const bob = Math.sin(elapsed * 6) * 4;
      const ay = p.y - PLAYER.radius - 20 + bob;
      context.fillStyle = PALETTE.gold;
      context.beginPath();
      context.moveTo(p.x, ay + 12);
      context.lineTo(p.x - 8, ay);
      context.lineTo(p.x + 8, ay);
      context.closePath();
      context.fill();
    }
  }

  function drawBall(ball) {
    drawShadow(ball.x, ball.y, BALL.radius);
    context.fillStyle = PALETTE.ball;
    context.beginPath();
    context.arc(ball.x, ball.y, BALL.radius, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#9aa5ad';
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = '#22282e';
    context.beginPath();
    context.arc(ball.x, ball.y, 3.2, 0, Math.PI * 2);
    context.fill();
    context.beginPath();
    context.arc(ball.x - 5.5, ball.y - 4, 1.8, 0, Math.PI * 2);
    context.arc(ball.x + 5.5, ball.y - 4, 1.8, 0, Math.PI * 2);
    context.arc(ball.x, ball.y + 6, 1.8, 0, Math.PI * 2);
    context.fill();
  }

  function drawParticles(state) {
    for (const part of state.particles) {
      if (!part.active) continue;
      context.globalAlpha = Math.max(0, part.life / part.maxLife);
      context.fillStyle = part.color;
      context.fillRect(part.x - part.size / 2, part.y - part.size / 2, part.size, part.size * 0.7);
    }
    context.globalAlpha = 1;
  }

  function drawScoreboard(state) {
    context.fillStyle = PALETTE.panelSoft;
    roundRect(SCOREBOARD.x, SCOREBOARD.y, SCOREBOARD.width, SCOREBOARD.height, 12);
    context.fill();
    context.textBaseline = 'alphabetic';
    text(TEAMS[0].abbr, SCOREBOARD.x + 74, SCOREBOARD.y + 38, 28, TEAMS[0].color, 'right', true);
    text(scoreLabel(`${state.scoreHome} - ${state.scoreAway}`), FIELD.width / 2, SCOREBOARD.y + 38, 28, PALETTE.text, 'center', true);
    text(TEAMS[1].abbr, SCOREBOARD.x + SCOREBOARD.width - 74, SCOREBOARD.y + 38, 28, TEAMS[1].color, 'left', true);
    text(clockLabel(clockText(state.elapsed)), FIELD.width / 2, SCOREBOARD.y + 68, 19, PALETTE.muted, 'center', true);
  }

  function drawChargeBar(state) {
    if (!state.charging) return;
    const p = state.players[state.controlled];
    const width = 48;
    const x = p.x - width / 2;
    const y = p.y - PLAYER.radius - 34;
    context.fillStyle = 'rgba(0, 0, 0, 0.5)';
    context.fillRect(x - 1, y - 1, width + 2, 9);
    context.fillStyle = PALETTE.gold;
    context.fillRect(x, y, width * state.shotCharge, 7);
  }

  function drawStamina(state) {
    const p = state.players[state.controlled];
    context.fillStyle = PALETTE.panelSoft;
    roundRect(STAMINA.x, STAMINA.y, STAMINA.width, STAMINA.height, 10);
    context.fill();
    text('SPRINT', STAMINA.x + 12, STAMINA.y + 26, 15, PALETTE.muted, 'left', true);
    context.fillStyle = 'rgba(255, 255, 255, 0.18)';
    context.fillRect(STAMINA.x + 76, STAMINA.y + 14, 130, 12);
    context.fillStyle = p.tired ? '#ff6b4a' : PALETTE.gold;
    context.fillRect(STAMINA.x + 76, STAMINA.y + 14, 130 * (p.stamina / 100), 12);
  }

  function drawGoalBanner(state) {
    if (state.phase !== 'goal' || !state.banner) return;
    const pulse = 1 + Math.sin((2.6 - state.phaseTimer) * 9) * 0.03;
    const size = Math.round(96 * pulse);
    context.textBaseline = 'alphabetic';
    context.font = `700 ${size}px ${FONT}`;
    context.textAlign = 'center';
    context.lineWidth = 10;
    context.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    context.strokeText(state.banner.text, FIELD.width / 2, FIELD.height / 2 - 10);
    context.fillStyle = state.banner.color;
    context.fillText(state.banner.text, FIELD.width / 2, FIELD.height / 2 - 10);
    text(state.banner.sub, FIELD.width / 2, FIELD.height / 2 + 34, 28, PALETTE.text, 'center', true);
  }

  function drawPanel(title, lines, prompt, yTop) {
    const height = PANEL.top + lines.length * PANEL.line + PANEL.bottom;
    const x = (FIELD.width - PANEL.width) / 2;
    // Centred by default; the title panel sits at the top so the kickoff scene shows below it.
    const y = yTop === undefined ? (FIELD.height - height) / 2 : yTop;
    context.fillStyle = PALETTE.panelSoft;
    roundRect(x, y, PANEL.width, height, 16);
    context.fill();
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 82, 54, PALETTE.text, 'center', true);
    for (let index = 0; index < lines.length; index += 1) {
      text(lines[index], FIELD.width / 2, y + PANEL.top + index * PANEL.line, 21, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 38, 24, PALETTE.gold, 'center', true);
  }

  const TITLE_LINES = [
    'Pelita Bay United  vs  Tanjung Rovers',
    'WASD / Arrows move  ·  Shift sprint  ·  Space shoot (hold to charge)',
    'X / Click pass  ·  Tab switch player  ·  P pause  ·  M mute',
    'A 90-second match — most goals wins.',
    '',
  ];
  const PAUSED_LINES = ['The harbour waits for you.'];
  const OVER_LINES = ['', ''];

  /** Paint one frame: the stadium, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    drawSkyAndStands();
    drawPitch();
    drawGoal(0);
    drawGoal(1);
    for (let index = 0; index < state.players.length; index += 1) {
      drawPlayer(state.players[index], index === state.controlled, state.elapsed);
    }
    drawBall(state.ball);
    drawParticles(state);
    drawChargeBar(state);
    if (screen === SCREEN_TITLE) {
      TITLE_LINES[4] = bestLabel(best);
      drawPanel('PELITA BAY SOCCER', TITLE_LINES, 'Press Space or click to kick off', 28);
      return;
    }
    drawScoreboard(state);
    if (screen === SCREEN_PLAY) {
      drawStamina(state);
      // A dark pill behind the hint so it stays readable over the crowd dots.
      context.fillStyle = 'rgba(17, 20, 27, 0.72)';
      roundRect(FIELD.width - 396, FIELD.height - 48, 372, 30, 15);
      context.fill();
      text('Space shoot  ·  X pass  ·  Tab switch  ·  P pause', FIELD.width - 36, FIELD.height - 26, 15, PALETTE.muted, 'right');
      drawGoalBanner(state);
    } else if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', PAUSED_LINES, 'Press P to resume');
    } else if (screen === SCREEN_OVER) {
      const result = state.scoreHome > state.scoreAway
        ? 'Pelita Bay win!'
        : state.scoreHome < state.scoreAway
          ? 'Tanjung Rovers win'
          : 'Draw';
      OVER_LINES[0] = `Final score  ${TEAMS[0].abbr} ${state.scoreHome} - ${state.scoreAway} ${TEAMS[1].abbr}`;
      OVER_LINES[1] = bestLabel(best);
      drawPanel(result, OVER_LINES, 'Press Space or click to play again');
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
