// Keyboard and pointer input. Held keys give a steering vector and the sprint/shoot holds;
// one-shot presses (start or restart, pause, switch player, mute, pass) are queued as bit flags
// and taken once by the loop, so a press between two frames is never lost and never counted twice.
// A pointer press is both a confirm (menus) and a pass target (during play); the loop decides
// which one it means from the screen it is on.

export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_SWITCH = 4;
export const ACTION_MUTE = 8;
export const ACTION_PASS = 16;

const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const CONFIRM = new Set(['Space', 'Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const PASS = new Set(['KeyX']);
const SWITCH = new Set(['Tab', 'KeyQ']);
const MUTE = new Set(['KeyM']);
const SPRINT = new Set(['ShiftLeft', 'ShiftRight']);
const SHOOT = new Set(['Space']);

export function createInput(target) {
  let up = false;
  let down = false;
  let left = false;
  let right = false;
  let sprint = false;
  let shoot = false;
  let actions = 0;
  let pointer = null;

  function clearHeld() {
    up = false;
    down = false;
    left = false;
    right = false;
    sprint = false;
    shoot = false;
  }

  window.addEventListener('keydown', (event) => {
    if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (SPRINT.has(event.code)) sprint = true;
    else if (SHOOT.has(event.code)) {
      shoot = true;
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (CONFIRM.has(event.code)) {
      if (!event.repeat) actions |= ACTION_CONFIRM;
    } else if (PAUSE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PAUSE;
    } else if (PASS.has(event.code)) {
      if (!event.repeat) actions |= ACTION_PASS;
    } else if (SWITCH.has(event.code)) {
      if (!event.repeat) actions |= ACTION_SWITCH;
    } else if (MUTE.has(event.code)) {
      if (!event.repeat) actions |= ACTION_MUTE;
    } else return;
    event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (SPRINT.has(event.code)) sprint = false;
    else if (SHOOT.has(event.code)) shoot = false;
  });
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', clearHeld);
  target.addEventListener('pointerdown', (event) => {
    actions |= ACTION_CONFIRM;
    pointer = { clientX: event.clientX, clientY: event.clientY };
  });

  return {
    /** Normalised steering vector: x right, y down, each in -1..1. */
    vector() {
      const x = (right ? 1 : 0) - (left ? 1 : 0);
      const y = (down ? 1 : 0) - (up ? 1 : 0);
      const len = Math.hypot(x, y);
      if (len <= 1) return { x, y };
      return { x: x / len, y: y / len };
    },
    sprint() {
      return sprint;
    },
    shootHeld() {
      return shoot;
    },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** The last pointer press in client pixels, taken once; null when there was none. */
    takePointer() {
      const taken = pointer;
      pointer = null;
      return taken;
    },
  };
}
