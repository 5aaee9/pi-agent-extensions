/** Values both halves must agree on. */

/** Channel-relative endpoint the browser half calls on the authenticated Connection API. */
export const REGENERATE_ENDPOINT = "thread-summary/regenerate";
/** Default title length limit, in Unicode code points. */
export const MAX_TITLE_CHARACTERS = 36;
/** Shortest and longest title length limit the settings accept. */
export const TITLE_CHARACTERS_RANGE = { min: 8, max: 80 } as const;
/** Longest custom title instructions the settings accept. */
export const MAX_INSTRUCTIONS_LENGTH = 2000;
