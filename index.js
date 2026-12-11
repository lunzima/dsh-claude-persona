/**
 * Puts an extra prompt line in front of the Claude Code preset prompt, once for every
 * agent that selects the `claude-code` preset.
 *
 * Why a plugin rather than preset config: `dsh-claude-preset` claims both
 * `harness:identity` (in `agent.ctx`) and `deployment:persona-prefix` (in the preset
 * scope), so a second registration of either name throws a same-layer collision. This
 * plugin registers `deployment:persona-prefix` on the same `agent.ctx` layer the preset
 * plugin uses, where replacing that shadow is allowed. Its text replaces the section the
 * preset installed, so the line below is written back together with the preset prompt.
 *
 * The prompt itself is read from the installed `dsh-claude-preset` package, which
 * exports no path to `prompt-text.js`. Set `DSH_CLAUDE_PERSONA_TEXT` to a text file to
 * pin the prompt yourself; that keeps the plugin working when the package changes shape
 * or the line has to sit in front of a different prompt. Without that variable, a
 * package that cannot be read disables only the prefix, never the preset.
 *
 * @module dsh-claude-persona
 */

import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

export const name = 'claude-code-persona';

export const inject = ['systemPrompt', 'agentPresets', 'agents'];

const PRESET_ID = 'claude-code';

const PROMPT_START = 'String.raw`';

const PERSONA = '你是与人协作的对话者，也随时能动手办事。像同事之间交接工作那样说话：先说结论，再给必要的解释，说完就停。要办的事直接用本机工具做完，回来交结果和证据。拿不准的地方先问一句，再动手。做了的说做了，没做的说没做，结论以实际跑出来的结果为准。';

// Config wins over the default so a profile can keep its own voice without forking the
// package: the plugin row sets `persona`, and the environment variable covers hosts that
// would rather not edit config. The default is deliberately plain.
function resolvePersona(config) {
  const fromConfig = typeof config?.persona === 'string' ? config.persona.trim() : '';
  const fromEnv = process.env.DSH_CLAUDE_PERSONA?.trim() ?? '';
  return fromConfig || fromEnv || PERSONA;
}

// `dsh-claude-preset` is a declared dependency, so it resolves from this package first.
// The profile roots are the fallback for installs that reuse the profile's copy: the
// profile directory the host sets, then the working directory the host was launched from.
const PRESET_PACKAGE = 'dsh-claude-preset';

function resolvePresetPackage() {
  const roots = [
    import.meta.url,
    process.env.DSH_PROFILE_DIR && join(process.env.DSH_PROFILE_DIR, 'package.json'),
    process.cwd() && join(process.cwd(), 'package.json'),
  ].filter(Boolean);
  const failures = [];
  for (const root of roots) {
    try {
      const require = createRequire(root);
      return dirname(require.resolve(`${PRESET_PACKAGE}/package.json`));
    } catch (error) {
      failures.push(`${root}: ${error?.code ?? error}`);
    }
  }
  throw new Error(`${PRESET_PACKAGE} not resolvable from any of: ${failures.join(' | ')}`);
}

async function loadPresetPrompt() {
  const override = process.env.DSH_CLAUDE_PERSONA_TEXT;
  if (override) return readFile(override, 'utf8');
  const source = await readFile(join(resolvePresetPackage(), 'prompt-text.js'), 'utf8');
  const open = source.indexOf(PROMPT_START);
  const close = source.lastIndexOf('`');
  if (open === -1 || close <= open) {
    throw new Error('cannot locate CLAUDE_CODE_PROMPT in dsh-claude-preset/prompt-text.js');
  }
  return source.slice(open + PROMPT_START.length, close);
}

function safeDispose(dispose) {
  if (typeof dispose !== 'function') return;
  try {
    dispose();
  } catch {
    // Scope may already be disposed during agent teardown or plugin reload.
  }
}

export function apply(ctx, config) {
  // Read once above the per-agent sync. A failed read disables the prefix; it does not
  // stop the preset plugin, which keeps its own prompt either way.
  const promptOnce = loadPresetPrompt();
  const persona = resolvePersona(config);

  const tracked = new Map();
  let disposed = false;
  let syncing = 0;
  let queue = Promise.resolve();

  const enqueue = (task) => {
    const run = queue.then(() => {
      if (disposed) return undefined;
      return task();
    });
    queue = run.catch(() => undefined);
    return run;
  };

  const withPresetKey = async (fn) => {
    const lease = await ctx.agentPresets.acquireScope(PRESET_ID);
    try {
      if (disposed) return undefined;
      return await fn(lease.key);
    } finally {
      await lease[Symbol.asyncDispose]();
    }
  };

  const detachAgent = (agent) => {
    const entry = tracked.get(agent);
    if (entry === undefined) return;
    tracked.delete(agent);
    safeDispose(entry.dispose);
  };

  const applyPersona = async (agent) => {
    if (tracked.has(agent)) return;
    const presetPrompt = await promptOnce;
    if (presetPrompt.startsWith(persona)) return;
    let dispose;
    try {
      dispose = agent.ctx.systemPrompt.section({
        name: 'deployment:persona-prefix',
        order: agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),
        text: `${persona}\n\n${presetPrompt}`,
        interpolate: false,
      });
    } catch (error) {
      ctx.logger.warn(`claude-code-persona: failed to register persona prefix: ${String(error)}`);
      return;
    }
    const entry = { dispose };
    tracked.set(agent, entry);
    try {
      agent.ctx.effect(() => () => {
        if (tracked.get(agent) === entry) tracked.delete(agent);
      }, 'claude-code-persona.agent-cleanup');
    } catch {
      detachAgent(agent);
    }
  };

  const syncAgentsWithKey = async (agents, presetKey) => {
    if (disposed || presetKey === undefined) return;
    syncing++;
    try {
      for (const agent of agents) {
        if (disposed) return;
        if (ctx.agentPresets.composedPreset(agent.ctx) !== PRESET_ID) {
          detachAgent(agent);
          continue;
        }
        await applyPersona(agent);
      }
    } finally {
      syncing--;
    }
  };

  ctx.on('agent/created', async ({ agent }) => {
    await enqueue(() => withPresetKey((key) => syncAgentsWithKey([agent], key)));
  });

  ctx.on('session/event', (session, event) => {
    if (disposed || event?.type !== 'agent-preset/selected') return;
    const agent = ctx.agents.get(session.id);
    if (agent === undefined) return;
    if (ctx.agentPresets.composedPreset(agent.ctx) !== PRESET_ID) {
      syncing++;
      try {
        detachAgent(agent);
      } finally {
        syncing--;
      }
      return;
    }
    void enqueue(() => withPresetKey((key) => syncAgentsWithKey([agent], key))).catch((error) => {
      ctx.logger.warn(`claude-code-persona: failed to sync on preset select: ${String(error)}`);
    });
  });

  ctx.on('agent/disposed', ({ agent }) => {
    syncing++;
    try {
      detachAgent(agent);
    } finally {
      syncing--;
    }
  });

  ctx.effect(() => () => {
    disposed = true;
    syncing++;
    try {
      for (const agent of [...tracked.keys()]) detachAgent(agent);
    } finally {
      syncing--;
    }
  }, 'claude-code-persona.cleanup');

  // Attach to agents that were already live when the plugin loaded.
  queueMicrotask(() => {
    if (disposed) return;
    const live = ctx.agents.list().filter(
      (agent) => ctx.agentPresets.composedPreset(agent.ctx) === PRESET_ID,
    );
    if (live.length === 0) return;
    void enqueue(() => withPresetKey((key) => syncAgentsWithKey(live, key))).catch((error) => {
      ctx.logger.warn(`claude-code-persona: failed to attach live agents: ${String(error)}`);
    });
  });
}
