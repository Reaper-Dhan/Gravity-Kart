// Kart geometry (shared with the model, see CONTRACT.md) and the numbers that decide how it drives.
export const G = 9.81;
export const WHEELBASE = 1.5, TRACK_W = 1.1, WHEEL_R = 0.24, WHEEL_Y = -0.12, REST_HEIGHT = 0.36;
export const HALF_L = 1.15, HALF_W = 0.675;
export const EMPTY_MASS = 160, BAG_MASS = 25, MAX_BAGS = 5;
export const WHEEL_POS = [[0.55, 0.75], [-0.55, 0.75], [0.55, -0.75], [-0.55, -0.75]]; // x, z of FL FR RL RR

export const SPRING = 8700; // N/m per wheel: about 2.4 Hz empty
export const DAMPER = 850, DAMPER_BUMP = 1300;
export const STATIC_SAG = (EMPTY_MASS * G) / 4 / SPRING;
export const TRAVEL = 0.13; // compression beyond rest where the bump stop bites
export const BUMP_STOP = 60000;

export const AIR = 1.2, CDA_UP = 0.57, CDA_TUCK = 0.39, CDA_BAG = 0.006;
export const BRAKE_FORCE = 1900; // N the brakes can make: heavier karts stop worse
export const PUSH_FORCE = 300, PUSH_SPEED = 4.5;

// Full-lock angle shrinks with speed so that tapping a key at 100 km/h stays gentle.
export const maxSteer = (v) => Math.min(0.55, Math.atan((WHEELBASE * 10.5) / (v * v + 1)) + 0.07);

export const massOf = (bags) => EMPTY_MASS + BAG_MASS * bags;
