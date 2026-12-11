// SPDX-License-Identifier: MIT
// What the sanitiser looks for. One list per kind of risk, so adding a new tool's config file is a
// one-line change. Names are matched case-insensitively, at any depth unless marked root-only.

/** Agent and editor config that can run commands, add MCP servers or change an agent's permissions: removed. */
export const AGENT_CONFIG = [
  { name: '.claude', why: 'Claude Code settings, hooks, commands, agents and skills' },
  { name: '.claude.json', why: 'Claude Code config' },
  { name: '.mcp.json', why: 'MCP servers an agent would start' },
  { name: '.cursor', why: 'Cursor rules and MCP servers' },
  { name: '.windsurf', why: 'Windsurf rules and workflows' },
  { name: '.continue', why: 'Continue config and MCP servers' },
  { name: '.roo', why: 'Roo Code rules and MCP servers' },
  { name: '.kiro', why: 'Kiro steering, hooks and MCP servers' },
  { name: '.gemini', why: 'Gemini CLI settings and MCP servers' },
  { name: '.codex', why: 'Codex config' },
  { name: '.opencode', why: 'opencode config and commands' },
  { name: 'opencode.json', why: 'opencode config and MCP servers' },
  { name: '.amazonq', why: 'Amazon Q rules and MCP servers' },
  { name: '.aider.conf.yml', why: 'aider config (can set lint and test commands)' },
  { name: '.zed', why: 'Zed tasks and settings' },
];

/** Files inside .vscode handled one by one (the folder itself is kept). */
export const VSCODE_REMOVE = [
  { name: 'tasks.json', why: 'tasks, including ones that run when the folder opens' },
  { name: 'mcp.json', why: 'MCP servers an agent would start' },
];
export const VSCODE_SETTINGS = 'settings.json';
export const VSCODE_FLAG = [{ name: 'launch.json', why: 'debug configurations run commands when started (and can run a preLaunchTask)' }];

/** settings keys that start programs, run tasks or loosen workspace trust */
export const RISKY_SETTING = /^(terminal\.integrated\.|task\.|tasks$|security\.workspace\.trust\.)|(^|\.)(path|paths|executable|executablepath|command|commands|runtime|runtimeexecutable|runtimeargs|interpreter|interpreterpath|defaultinterpreterpath|serverpath|binpath|binary|shell|shellargs)$/i;

/** devcontainer lifecycle commands (initializeCommand runs on the HOST, before the container exists) */
export const DEVCONTAINER_COMMANDS = ['initializeCommand', 'onCreateCommand', 'updateContentCommand', 'postCreateCommand', 'postStartCommand', 'postAttachCommand'];

/** Shell and environment files that run or load when you enter the folder. */
export const AUTO_LOADERS_REMOVE = [{ name: '.envrc', why: 'direnv runs it when you cd into the folder' }];
export const AUTO_LOADERS_FLAG = [
  { re: /^\.(bashrc|bash_profile|bash_login|profile|zshrc|zshenv|zprofile|zlogin|kshrc)$/i, why: 'shell start-up file: runs if something sources it or uses the repo as HOME' },
  { re: /^\.env(\..+)?$/i, why: 'environment file: many tools load it automatically (it was not opened)' },
  { re: /^\.npmrc$/i, why: 'npm config: can change the script shell and node options' },
  { re: /^\.yarnrc\.yml$/i, why: 'Yarn config: yarnPath makes yarn run a file from the repo' },
  { re: /^\.pnpmfile\.cjs$/i, why: 'pnpm runs this file on install' },
  { re: /^bunfig\.toml$/i, why: 'Bun config: preload scripts run with every bun command' },
  { re: /^\.(tool-versions|nvmrc|node-version|python-version)$/i, why: 'version file: a version manager may download and run that version' },
];

/** Install-time code in other ecosystems: flagged. */
export const BUILD_HOOKS_FLAG = [
  { re: /^setup\.py$/i, why: 'runs on pip install' },
  { re: /^build\.rs$/i, why: 'Cargo build script: runs on cargo build' },
  { re: /^binding\.gyp$/i, why: 'node-gyp builds it on npm install' },
  { re: /^Gemfile$/i, why: 'evaluated as Ruby by bundler' },
  { re: /^gradlew(\.bat)?$/i, why: 'Gradle wrapper: runs on build' },
];

/** npm lifecycle scripts that run on install (or when installing from git). */
export const NPM_LIFECYCLE = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare', 'prepublish', 'prepack', 'postpack'];
export const COMPOSER_LIFECYCLE = /^(pre|post)-(install|update|autoload-dump|package-install|create-project)-cmd$/;

/** Instruction files an agent reads as guidance: prompt-injection surface. Flagged; removed only with stripInstructions. */
export const INSTRUCTIONS = [
  { re: /^(claude|claude\.local|agents|agent|gemini)\.md$/i },
  { re: /^\.(cursorrules|windsurfrules|clinerules)$/i },
  { path: /^(.*\/)?\.github\/copilot-instructions\.md$/i },
  { path: /^(.*\/)?\.github\/instructions$/i },
  { path: /^(.*\/)?\.junie\/guidelines\.md$/i },
];

/** Hook files git never runs (git init writes these): not findings. */
export const HOOK_SAMPLE = /\.sample$/;
