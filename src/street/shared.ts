// Numbers both the shaders and street.ts need. Each lives here once and is
// written into the shader text (see shaders.ts), so the two can't drift apart.

/** The camera's turn (radians) and the compass bearing the window faces. */
export const VIEW = { yaw: 0.78, facing: 90 };
/** Windows are split into this many groups; a chord change flips one group. */
export const WIN_GROUPS = 40;
/** How many lamps (from the first) and shops are in view, for the music to pick from. */
export const SEEN = { lamps: 5, shops: 6 };

/** A number written the way GLSL wants a float: always with a decimal point. */
export const glsl = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
