// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical area;
// the renderer scales it to the window, so no rule below depends on the screen size.

export const FIELD = { width: 1280, height: 720 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** The pitch rectangle inside the stands. Goals sit on its left and right edges. */
export const PITCH = { left: 96, right: 1184, top: 108, bottom: 612, cx: 640, cy: 360 };

/** Half the height of a goal mouth, and how deep the net sticks out past the goal line. */
export const GOAL = { half: 52, depth: 26 };

/** A match lasts 90 real seconds; the clock shows it as a 90-minute match, one minute a second. */
export const MATCH = { duration: 90 };

export const PLAYER = {
  radius: 17,
  speed: 300,
  carrierSpeed: 295,
  gkSpeed: 160,
  sprintMultiplier: 1.45,
  accel: 2600,
  staminaDrain: 26,
  staminaRegen: 20,
};

export const BALL = {
  radius: 11,
  /** Exponential damping: velocity is multiplied by e^(-friction * dt) each step. */
  friction: 0.55,
  maxSpeed: 1150,
  /** Below this speed the ball is treated as loose enough to trap and dribble. */
  trapSpeed: 420,
  stopSpeed: 14,
};

export const SHOOT = {
  chargeSeconds: 0.7,
  minPower: 0.12,
  minSpeed: 600,
  speedPerPower: 680,
  range: 340,
};

export const PASS = { speed: 430, cooldown: 0.9 };
export const TACKLE = {
  cooldown: 1.0,
  failCooldown: 1.4,
  stealSpeed: 420,
  /** A tackle is not a guaranteed steal: a beaten defender is out of the play briefly. */
  success: 0.55,
};

export const TEAMS = [
  {
    name: 'Pelita Bay United',
    abbr: 'PBU',
    color: '#0fb5a3',
    dark: '#0a7d71',
    text: '#0fb5a3',
  },
  {
    name: 'Tanjung Rovers',
    abbr: 'TAN',
    color: '#ff6b4a',
    dark: '#d14a2c',
    text: '#ff6b4a',
  },
];

export const PALETTE = {
  backdrop: '#0e2a4a',
  skyTop: '#6fbdf0',
  skyBottom: '#d9f1ff',
  stands: '#3c4a63',
  pitchA: '#43a85e',
  pitchB: '#379a52',
  line: '#f5f8f5',
  panel: '#12233d',
  panelSoft: 'rgba(18, 35, 61, 0.88)',
  text: '#f2f6fa',
  muted: '#aebfd0',
  gold: '#ffd94d',
  ball: '#f8f8f2',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best result (most Pelita Bay goals in one match) is kept between visits. */
export const BEST_KEY = 'pelita-bay-soccer.best';
