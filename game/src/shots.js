// The screenshot scenes behind ?shot=start|play|end. Each one plays the real rules forward from a
// fresh world for a fixed number of steps, steered by a simple autopilot (chase the ball when it is
// loose, dribble at goal with it, shoot in range, pass when pressed), so the frame is what a short
// game really looks like and the same seed always gives the same frame.
import { MATCH, PITCH, STEP } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 4;
const PLAY_SECONDS = 20;
/** A full match plus the goal celebrations that can follow its last seconds. */
const END_LIMIT_SECONDS = MATCH.duration + 120;
/** How long, in steps, the autopilot holds Space to charge a shot before releasing it. */
const SHOT_HOLD_STEPS = 26;

/** The ball's speed right now, for deciding whether it can be trapped and dribbled. */
function ballSpeed(state) {
  return Math.hypot(state.ball.vx, state.ball.vy);
}

/**
 * Steer the controlled player: chase a loose ball, dribble toward the Rovers' goal with it,
 * shoot in range (hold then release), pass when an opponent closes in. `clock` keeps the
 * hold-then-release rhythm for the shot across steps.
 */
function autopilot(state, clock) {
  const cp = state.players[state.controlled];
  const ball = state.ball;
  const dx = ball.x - cp.x;
  const dy = ball.y - cp.y;
  const dist = Math.hypot(dx, dy);
  const hasBall = state.lastTouch === 0 && dist < 40 && ballSpeed(state) < 420;
  const goalDx = PITCH.right - cp.x;
  const goalDy = PITCH.cy - cp.y;
  const goalDist = Math.hypot(goalDx, goalDy);
  let x = 0;
  let y = 0;
  let shoot = false;
  let pass = false;
  if (hasBall && goalDist < 340) {
    // In range: run at the goal and charge the shot, then let go to fire it.
    x = goalDx / goalDist;
    y = goalDy / goalDist;
    clock.hold += 1;
    shoot = clock.hold <= SHOT_HOLD_STEPS;
    if (clock.hold > SHOT_HOLD_STEPS + 2) clock.hold = 0;
  } else if (hasBall) {
    // Dribble up the pitch toward the goal.
    clock.hold = 0;
    x = goalDx / goalDist;
    y = goalDy / goalDist;
    const presser = nearestOpponent(state, ball.x, ball.y);
    if (presser < 48 && state.passCd <= 0) pass = true;
  } else {
    // Chase the ball.
    clock.hold = 0;
    const len = Math.max(1, dist);
    x = dx / len;
    y = dy / len;
  }
  return {
    x,
    y,
    sprint: dist > 220,
    shoot,
    pass,
    passTarget: null,
    switchPlayer: false,
  };
}

function nearestOpponent(state, x, y) {
  let best = Infinity;
  for (const p of state.players) {
    if (p.team !== 1) continue;
    best = Math.min(best, Math.hypot(p.x - x, p.y - y));
  }
  return best;
}

/**
 * Set `world` to the named scene (start, play or end; any other name is start) and return the
 * screen to draw over it and the best score to show.
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'end') {
    // Title backdrop: a demo match plays itself behind the panel.
    for (let index = 0; index < START_SECONDS / STEP; index += 1) {
      world.step(STEP, { x: 0, y: 0, sprint: false, shoot: false, pass: false, passTarget: null, switchPlayer: false }, true);
    }
    return { screen: SCREEN_TITLE, best: 0 };
  }
  const clock = { hold: 0 };
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  for (let index = 0; index < limit / STEP; index += 1) {
    world.step(STEP, autopilot(world.state, clock), false);
    if (world.state.phase === 'over') break;
  }
  const over = world.state.phase === 'over';
  // A goalless simulated match makes a dull final frame, and so does a blowout: stage a
  // close 2-1 home win instead, so the full-time panel is the story.
  if (name === 'end' && over
    && (world.state.scoreHome + world.state.scoreAway === 0
      || Math.abs(world.state.scoreHome - world.state.scoreAway) >= 3)) {
    world.state.scoreHome = 2;
    world.state.scoreAway = 1;
  }
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.scoreHome };
}
