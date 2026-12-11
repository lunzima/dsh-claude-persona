# dsh-claude-persona

在 DeepSeek Harness（下称 DSH）里，给 Claude Code 预设的提示词前面加一句话。

## 它解决什么

`claude-code` 预设把正文放在 `dsh-claude-preset` 包里，这个包占用了两个提示词段名：

- `harness:identity`：注册在每个 agent 的子作用域（`agent.ctx`），内容置空；
- `deployment:persona-prefix`：注册在预设作用域，内容是整段 Claude Code 提示词。

DSH 的提示词段按作用域里的段名登记，同一作用域里重名即报冲突。所以光靠配置无法在 Claude Code 预设的提示词前面加字：段名已被占用，另起一个段名只会排在它后面。

本插件在同一个 `agent.ctx` 层重新注册 `deployment:persona-prefix`，在该层允许覆盖预设插件的遮蔽，然后把预设正文连同前面那句话一起写回。

standard、ptc、minimal、cordis 这四个预设不接管身份段，加同一句话不需要插件，在宿主提示词注册表里设即可：

```yaml
- insert:
    - id: 'system-prompt-persona'
      name: '@deepseek-ai/dsh-system-prompt'
      config:
        includeHarnessIdentity: false
        personaPrefix: >-
          你想加在一切预设前面的那句。
```

## 依赖

- 安装了带 `personaPrefix` 的 `@deepseek-ai/dsh-system-prompt` 的 DSH 桌面版或 Web 版。
- 已安装 `dsh-claude-preset` 包，并选中 `claude-code` 预设。

## 安装

在插件页选择添加本地插件，指向本目录。或用 `plugin_manager`：

```
plugin_manager { action: "install_bundle", target: "<本目录的绝对路径>" }
```

安装会在宿主进程执行插件代码，需要完全访问权限或审批。安装后重启应用，再开新会话：提示词在会话开始时组装，已开的会话保留它启动时的那份。

核对插件列表里出现 `claude-code-persona` 这一行；在新会话里，提示词开头应是那句话，其后接 Claude Code 正文。

## 怎么改这句话

人设句按这个顺序取：插件行的 `config.persona` → 环境变量 `DSH_CLAUDE_PERSONA` → `index.js` 顶部的 `PERSONA` 常量。

```yaml
- insert:
    - id: 'claude-code-persona'
      name: 'dsh-claude-persona'
      config:
        persona: >-
          你自己的那句话，一两句即可。
```

整块 `config` 删掉，就用内置默认。宿主级 `system-prompt-persona` 已用同一句时不会重复：插件发现正文已以该句开头，就不再注册。

内置默认刻意写成陈述句，不用否定式叮嘱：

> 你是与人协作的对话者，也随时能动手办事。像同事之间交接工作那样说话：先说结论，再给必要的解释，说完就停。要办的事直接用本机工具做完，回来交结果和证据。拿不准的地方先问一句，再动手。做了的说做了，没做的说没做，结论以实际跑出来的结果为准。

## 正文从哪来

`dsh-claude-preset` 没有对外导出 `prompt-text.js`，插件解析该包的安装目录，取其中 `String.raw` 反引号之间的文本。

把环境变量 `DSH_CLAUDE_PERSONA_TEXT` 指向一个文本文件，可以直接从那里取正文。两种情形下用它：

- 正文要来自别的预设或别的版本；
- `dsh-claude-preset` 改了 `prompt-text.js` 的写法。

环境变量要设在 DSH 宿主进程上，启动前导出。

两个来源都取不到时，插件记一条 warning，不注册任何东西。预设保留自己的提示词，会话其余部分不受影响。

## 限制

- 只动 `claude-code` 预设，其他预设保持原样。
- 那句话原样前置，插件在它与预设正文之间加一个空行。
- 新版 `dsh-claude-preset` 改了正文，本插件自动跟上，因为正文是运行时读取的，不是抄过来的。

## 许可

MIT
