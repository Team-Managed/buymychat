import { styleText } from "node:util";

// The web's palette as far as a terminal allows (apps/web/DESIGN.md): mint and pale mint accents on black, red for
// errors. Truecolor codes only on a terminal that wants color; pipes and NO_COLOR get plain text for scripts.
const color = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== "dumb";
const rgb = (r: number, g: number, b: number) => (text: string) => (color ? `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m` : text);

export const mint = rgb(0x73, 0xba, 0x9b);
export const pale = rgb(0xd5, 0xf2, 0xe3);
export const red = rgb(0xef, 0x23, 0x3c);
export const dim = (text: string) => styleText("dim", text);
export const bold = (text: string) => styleText("bold", text);
/** ENS names and prices: the web shows them in monospace, the terminal in pale mint. */
export const name = pale;
