# dsh-claude-persona

Adds one line of text in front of the Claude Code agent preset prompt in DeepSeek Harness (DSH).

## What it solves

The `claude-code` preset ships its prompt inside `dsh-claude-preset`, which claims two prompt sections:

- `harness:identity` in each agent's child scope (`agent.ctx`), replaced with an empty string;
- `deployment:persona-prefix` in the preset scope, holding the whole Claude Code prompt.

DSH prompt sections are registered by name per layer; a second registration of the same name in the same layer throws a collision error. Preset configuration therefore cannot add text in front of the Claude Code prompt: the name is already taken, and adding a separately named section places the text after it.

This plugin registers `deployment:persona-prefix` in the same `agent.ctx` layer, where replacing the preset plugin's shadow is allowed, and writes the preset prompt back with the persona line in front of it.

For presets that do not replace the harness identity themselves (`standard`, `ptc`, `minimal`, `cordis`), the same line is set without a plugin, through the host prompt registry:

```yaml
- insert:
    - id: 'system-prompt-persona'
      name: '@deepseek-ai/dsh-system-prompt'
      config:
        includeHarnessIdentity: false
        personaPrefix: >-
          你想加在一切预设前面的那句。
```

## Requirements

- DeepSeek Harness desktop or web, version that ships `@deepseek-ai/dsh-system-prompt` with `personaPrefix`.
- The `dsh-claude-preset` package installed and the `claude-code` preset selected.

The dependency is declared, so installing this plugin installs `dsh-claude-preset` alongside it when the registry is reachable. When the profile already carries the package, the plugin resolves that copy instead: `DSH_PROFILE_DIR` first, then the working directory the host was launched from. Nothing else needs to be installed by hand.

## Install

From the plugin page, choose Add plugin and point it at this directory. From the `plugin_manager` tool:

```
plugin_manager { action: "install_bundle", target: "<absolute path to this directory>" }
```

Installing runs plugin code in the host process, so it needs full access or approval. Restart the application, then open a new session: the prompt is assembled when a session starts, so the current session keeps the prompt it began with.

Verify the row `claude-code-persona` in the plugin list and, in a new session, that the prompt begins with the persona line followed by the Claude Code text.

## Change the line

The line comes from, in order: `config.persona` on the plugin row, the `DSH_CLAUDE_PERSONA` environment variable, then the built-in default in `PERSONA` at the top of `index.js`.

```yaml
- insert:
    - id: 'claude-code-persona'
      name: 'dsh-claude-persona'
      config:
        persona: >-
          Your own line, one or two sentences.
```

Drop the whole `config` block to keep the built-in default. The plugin skips registration when the resolved prompt already starts with the line, so a host-level `system-prompt-persona` using the same text does not double it.

The built-in default is deliberately plain, and written as statements rather than prohibitions:

> 你是与人协作的对话者，也随时能动手办事。像同事之间交接工作那样说话：先说结论，再给必要的解释，说完就停。要办的事直接用本机工具做完，回来交结果和证据。拿不准的地方先问一句，再动手。做了的说做了，没做的说没做，结论以实际跑出来的结果为准。

## How the prompt is read

`dsh-claude-preset` exports no path to `prompt-text.js`, so the plugin looks in the installed package and extracts the text between `String.raw`` ` and the final backtick of that file.

The package is a declared dependency (`1.0.3`), pinned because the extraction depends on how `prompt-text.js` is written. A newer `dsh-claude-preset` updates the prompt only after the pin is raised and the extraction is checked again against the new file.

Set `DSH_CLAUDE_PERSONA_TEXT` to a text file path to read the prompt from there instead. Use it when:

- the prompt must come from a different preset or version;
- `dsh-claude-preset` changes the shape of `prompt-text.js`;

The environment variable applies to the DSH host process, so export it before starting DSH.

When neither source can be read, the plugin logs one warning and registers nothing. The preset keeps its own prompt, and nothing else in the session changes.

## Limits

- Only the `claude-code` preset is touched. Other presets keep whatever they mount.
- The line is prepended verbatim; the plugin adds a blank line between it and the preset prompt.
- A CSS or prompt change in a newer `dsh-claude-preset` is inherited, because the text is read from the installed package rather than copied into this one.

## Licence

MIT
