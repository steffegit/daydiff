import { homedir } from 'node:os';
import { basename } from 'node:path';

const MAX_TITLE = 100;

/**
 * Messages the agent or the app around it put in the "user" role, which the person never typed:
 * Claude Code's command output and caveats, Codex's environment and AGENTS.md preamble.
 */
const INJECTED = [
  /^Caveat: The messages below were generated/i,
  /^<local-command-(?:stdout|stderr|caveat)>/,
  /^<environment_context>/,
  /^<user_instructions>/,
  /^<permissions instructions>/,
  /^# AGENTS\.md instructions/,
  /^\[Request interrupted by user/,
  /^<turn_aborted>/,
];

/** Tags whose whole content is noise in a title: pasted blobs, reminders, editor context. */
const NOISE_BLOCKS = ['pasted_content', 'system-reminder', 'command-message', 'local-command-stdout', 'ide_selection', 'ide_opened_file', 't3_context', 'context', 'attachment'];

export function isInjectedPrompt(text: string): boolean {
  const trimmed = text.trimStart();
  return INJECTED.some((pattern) => pattern.test(trimmed));
}

/** Collapses whitespace and shortens to a title on a word boundary. */
export function tidyTitle(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (flat.length <= MAX_TITLE) return flat;
  const cut = flat.slice(0, MAX_TITLE - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > MAX_TITLE * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/**
 * A readable title from the first thing the person asked, for agents that keep no title of
 * their own: slash commands keep their name, pasted blobs and reminders are dropped, and
 * mentioned files show by name instead of full path.
 */
export function promptTitle(text: string, home = homedir()): string {
  if (!text || isInjectedPrompt(text)) return '';
  let value = text;
  const command = /<command-name>\s*([^<]+?)\s*<\/command-name>/.exec(value)?.[1];
  if (command) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(value)?.[1] ?? '';
    value = `${command.startsWith('/') ? command : `/${command}`} ${args}`;
  }
  for (const tag of NOISE_BLOCKS) {
    value = value.replace(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}>`, 'g'), ' ');
  }
  value = value
    .replace(/<\/?[A-Za-z_][\w:-]*(?:\s[^>]*)?\/?>/g, ' ')
    .replace(/@"([^"]+)"/g, (_, path: string) => basename(path))
    .replace(/@((?:~|\/)[^\s"']+)/g, (_, path: string) => basename(path));
  if (home && home !== '/') value = value.split(`${home}/`).join('~/');
  return tidyTitle(value);
}

/** The first human message that makes a usable title. */
export function firstPromptTitle(parts: Array<{ actor: string; text: string }>, home = homedir()): string {
  for (const part of parts) {
    if (part.actor !== 'human') continue;
    const title = promptTitle(part.text, home);
    if (title) return title;
  }
  return '';
}
