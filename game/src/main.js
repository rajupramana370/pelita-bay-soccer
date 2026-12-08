// Boot and the one loop: input is read every frame, the world advances in fixed 1/60 s steps
// (several in a slow frame, none in a fast one), and the renderer paints what is there. The game
// moves between four screens: title, play, paused and game over. All sound is synthesized with
// WebAudio (kick thump, whistle, goal cheer, UI click) and starts only after a first gesture.
//
// ?seed=N fixes the match. ?shot=start|play|end (with &seed=N) stages that scene instead of
// running the loop, paints it twice and sets window.__shotReady for a screenshot.
import { BEST_KEY, FIELD, STEP } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_FULLTIME, EVENT_GOAL, EVENT_KICK, EVENT_WHISTLE } from './world.js';
import {
  ACTION_CONFIRM,
  ACTION_MUTE,
  ACTION_PASS,
  ACTION_PAUSE,
  ACTION_SWITCH,
  createInput,
} from './input.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;
/** No input at all: the title screen's demo match and the shot scenes run on this. */
const ZERO_CTRL = { x: 0, y: 0, sprint: false, shoot: false, pass: false, passTarget: null, switchPlayer: false };

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);

/** Synthesized sound: one AudioContext, built on the first gesture, muted with M. */
let audio = null;
let muted = false;

function ensureAudio() {
  if (!audio) {
    try {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (Ctor) audio = new Ctor();
    } catch {
      audio = null;
    }
  }
  if (audio && audio.state === 'suspended') audio.resume().catch(() => {});
}

function tone(freqFrom, freqTo, duration, type, gainValue, delay) {
  if (!audio || muted) return;
  try {
    const start = audio.currentTime + (delay || 0);
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqFrom, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqTo), start + duration);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(gainValue, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
    osc.connect(gain).connect(audio.destination);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  } catch {
    // Sound is garnish: a failure here must never break the game.
  }
}

function playKick() {
  tone(150, 45, 0.14, 'sine', 0.5, 0);
}

function playClick() {
  tone(700, 700, 0.06, 'square', 0.12, 0);
}

function playWhistle() {
  // Two blasts: a short peep, then a longer one, both at referee pitch.
  tone(2350, 2250, 0.32, 'square', 0.14, 0);
  tone(2350, 2250, 0.55, 'square', 0.14, 0.42);
}

function playCheer() {
  if (!audio || muted) return;
  try {
    const duration = 1.4;
    const buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * duration), audio.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < data.length; index += 1) {
      data[index] = (Math.random() * 2 - 1) * (1 - index / data.length);
    }
    const source = audio.createBufferSource();
    source.buffer = buffer;
    const filter = audio.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 900;
    filter.Q.value = 0.6;
    const gain = audio.createGain();
    gain.gain.setValueAtTime(0, audio.currentTime);
    gain.gain.linearRampToValueAtTime(0.35, audio.currentTime + 0.15);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    source.connect(filter).connect(gain).connect(audio.destination);
    source.start();
  } catch {
    // Sound is garnish: a failure here must never break the game.
  }
}

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();

  // Screen readers (and anyone watching the page's text) hear the screen changes and each goal.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    ensureAudio();
    playClick();
    world.reset();
    accumulator = 0;
    screen = SCREEN_PLAY;
    playWhistle();
    announce('Kick off. Pelita Bay United versus Tanjung Rovers. 90 seconds.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.scoreHome > best) {
      best = world.state.scoreHome;
      saveBest(best);
    }
    const result = world.state.scoreHome > world.state.scoreAway
      ? 'Pelita Bay United win'
      : world.state.scoreHome < world.state.scoreAway
        ? 'Tanjung Rovers win'
        : 'Draw';
    announce(`Full time. ${result}, ${world.state.scoreHome} - ${world.state.scoreAway}. Best ${best} goals.`);
  }

  /** Turn a client-pixel pointer press into logical field coordinates. */
  function toLogical(clientX, clientY) {
    const scale = Math.min(window.innerWidth / FIELD.width, window.innerHeight / FIELD.height);
    const ox = (window.innerWidth - FIELD.width * scale) / 2;
    const oy = (window.innerHeight - FIELD.height * scale) / 2;
    return { x: (clientX - ox) / scale, y: (clientY - oy) / scale };
  }

  function stepGame(actions, pointer) {
    if (screen === SCREEN_TITLE) {
      world.step(STEP, ZERO_CTRL, true);
      return;
    }
    const vector = input.vector();
    const events = world.step(STEP, {
      x: vector.x,
      y: vector.y,
      sprint: input.sprint(),
      shoot: input.shootHeld(),
      pass: (actions & ACTION_PASS) !== 0 || pointer !== null,
      passTarget: pointer ? toLogical(pointer.clientX, pointer.clientY) : null,
      switchPlayer: (actions & ACTION_SWITCH) !== 0,
    }, false);
    if (events & EVENT_KICK) playKick();
    if (events & EVENT_GOAL) {
      playCheer();
      announce(`Goal! Pelita Bay ${world.state.scoreHome}, Tanjung ${world.state.scoreAway}.`);
    }
    if (events & EVENT_WHISTLE) playWhistle();
    if (events & EVENT_FULLTIME) endGame();
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    const actions = input.takeActions();
    const pointer = input.takePointer();
    if (pointer) ensureAudio();
    if (actions & ACTION_MUTE) {
      muted = !muted;
      announce(muted ? 'Muted.' : 'Sound on.');
    }
    if (actions & ACTION_CONFIRM) ensureAudio();
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      startGame();
    } else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      // One-shot presses belong to the first step only; later steps in this frame get the holds.
      let first = true;
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        stepGame(first ? actions : 0, first ? pointer : null);
        accumulator -= STEP;
        first = false;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best);
  }

  // Leaving the tab pauses a running game rather than letting the clock run unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });

  announce('Pelita Bay Soccer. Press Space or click to kick off.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
