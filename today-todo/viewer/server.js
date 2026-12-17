const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const {
  CLAUDE_JOBS_DIR,
  TESTED_CLAUDE_CLI_VERSION,
  readJobState,
  markWorkspaceTrusted,
  launchBackground,
  runClaudeQuietly,
  splitRequest,
  suggestTasks,
  pendingQuestionsOf,
  detectCliVersion,
  cliVersion,
} = require('./claude-cli');

const PORT = process.env.VIEWER_PORT ? Number(process.env.VIEWER_PORT) : 3131;
const TODO_DIR = process.env.VIEWER_TODO_DIR
  ? path.resolve(process.env.VIEWER_TODO_DIR)
  : path.resolve(__dirname, '..');
const PROJECTS_ROOT = path.resolve(TODO_DIR, '..');
const PUBLIC_DIR = __dirname;
const DATA_DIR = process.env.VIEWER_DATA_DIR
  ? path.resolve(process.env.VIEWER_DATA_DIR)
  : path.join(__dirname, 'data');
// stop が返った直後の resume は約22%でコピーになり、3秒以上待てば0件だった（claude-integration-audit.md §5 U6）。
const STOP_SETTLE_MS = process.env.VIEWER_STOP_SETTLE_MS ? Number(process.env.VIEWER_STOP_SETTLE_MS) : 3000;
const CLAUDE_SETTINGS_PATH = process.env.VIEWER_CLAUDE_SETTINGS
  ? path.resolve(process.env.VIEWER_CLAUDE_SETTINGS)
  : path.join(os.homedir(), '.claude', 'settings.json');
const RATE_LIMITS_PATH = process.env.VIEWER_RATE_LIMITS_PATH
  ? path.resolve(process.env.VIEWER_RATE_LIMITS_PATH)
  : path.join(os.homedir(), '.cache', 'claude-statusline', 'rate-limits.json');
const LAUNCH_SETTINGS_PATH = path.join(DATA_DIR, 'launch-settings.json');
// 先頭を英数字に限定し、`--xxx`のような値がclaudeのオプションとして解釈されるのを防ぐ。
const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._\[\]-]{0,63}$/;
const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];

const SKILLS_DIR = process.env.VIEWER_SKILLS_DIR
  ? path.resolve(process.env.VIEWER_SKILLS_DIR)
  : path.join(os.homedir(), '.claude', 'skills');
const COMMANDS_DIR = process.env.VIEWER_COMMANDS_DIR
  ? path.resolve(process.env.VIEWER_COMMANDS_DIR)
  : path.join(os.homedir(), '.claude', 'commands');
const SKILL_CWD = process.env.VIEWER_SKILL_CWD
  ? path.resolve(process.env.VIEWER_SKILL_CWD)
  : path.join(os.homedir(), '.claude');
const SKILL_SESSIONS_PATH = path.join(DATA_DIR, 'skill-sessions.json');
const CHAT_SESSIONS_PATH = path.join(DATA_DIR, 'chat-sessions.json');
const CHAT_SUGGESTIONS_PATH = path.join(DATA_DIR, 'chat-suggestions.json');
const TODO_IMPORT_SESSION_PATH = path.join(DATA_DIR, 'todo-import-session.json');
const COLUMN_ORDER_PATH = path.join(DATA_DIR, 'column-order.json');
const COLUMN_FAVORITES_PATH = path.join(DATA_DIR, 'column-favorites.json');
const INBOX_PATH = path.join(DATA_DIR, 'inbox.json');
const CARD_MARKS_PATH = path.join(DATA_DIR, 'card-marks.json');
const CARD_INDEX_PATH = path.join(DATA_DIR, 'card-index.json');
const CARD_INDEX_MAX = 2000;
const CARRY_OVER_LOOKBACK_FILES = 14;
const CARD_STATUSES = new Set(['today', 'hold']);
const INBOX_ATTACHMENTS_DIR = path.join(DATA_DIR, 'attachments', 'inbox');

const CLAUDE_PROJECTS_DIR = process.env.VIEWER_CLAUDE_PROJECTS_DIR
  ? path.resolve(process.env.VIEWER_CLAUDE_PROJECTS_DIR)
  : path.join(os.homedir(), '.claude', 'projects');
// USD/MTok（Anthropic API公開単価、2026-09時点）。前方一致で引くため、長い接頭辞を先に置く。
const MODEL_PRICES = [
  ['claude-fable-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-mythos-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-fable-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-mythos-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.2 }],
  ['claude-sonnet-5', { input: 2, output: 10, cacheRead: 0.2 }],
  ['claude-sonnet-4-6', { input: 3, output: 15, cacheRead: 0.3 }],
  ['claude-haiku-5-5', { input: 0.1, output: 0.5, cacheRead: 0.01 }],
  ['claude-haiku-4-5', { input: 1, output: 5, cacheRead: 0.1 }],
];

function findModelPrice(model) {
  const hit = MODEL_PRICES.find(([prefix]) => model.startsWith(prefix));
  return hit ? hit[1] : null;
}

function countUsageTokens(usage) {
  return (usage.input_tokens || 0) + (usage.output_tokens || 0) +
    (usage.cache_read_input_tokens || 0) + (usage.cache_creation_input_tokens || 0);
}

function computeUsageCostUsd(usage, price) {
  const breakdown = usage.cache_creation;
  const write5m = breakdown ? breakdown.ephemeral_5m_input_tokens || 0 : usage.cache_creation_input_tokens || 0;
  const write1h = breakdown ? breakdown.ephemeral_1h_input_tokens || 0 : 0;
  const perMTok = (usage.input_tokens || 0) * price.input + (usage.output_tokens || 0) * price.output +
    (usage.cache_read_input_tokens || 0) * price.cacheRead + write5m * price.input * 1.25 + write1h * price.input * 2;
  return (perMTok / 1_000_000) * (usage.speed === 'fast' ? 2 : 1);
}

function formatLocalMonth(timestamp) {
  const d = new Date(timestamp);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// transcriptは数百MBになりうるため、mtimeとsizeが変わらない限り解析結果を使い回す。
const transcriptCostCache = new Map();

function readTranscriptCostEntries(filePath) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    return [];
  }
  const cached = transcriptCostCache.get(filePath);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.entries;
  const entries = [];
  for (const line of fs.readFileSync(filePath, 'utf-8').split('\n')) {
    if (!line.includes('"usage"')) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    const message = record.message;
    if (!message || !message.usage || !message.id || !message.model || message.model === '<synthetic>') continue;
    const price = findModelPrice(message.model);
    entries.push({
      id: message.id,
      month: formatLocalMonth(record.timestamp),
      model: message.model,
      tokens: countUsageTokens(message.usage),
      usd: price ? computeUsageCostUsd(message.usage, price) : null,
    });
  }
  transcriptCostCache.set(filePath, { mtimeMs: stat.mtimeMs, size: stat.size, entries });
  return entries;
}

function listJsonlFilesRecursively(dir) {
  let dirents;
  try {
    dirents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return dirents.flatMap((d) => {
    const full = path.join(dir, d.name);
    if (d.isDirectory()) return listJsonlFilesRecursively(full);
    return d.name.endsWith('.jsonl') ? [full] : [];
  });
}

// 同じmessage.idは1応答につき複数行書かれ、resume等でファイルをまたいで複製されることもあるため、全体で1回だけ数える。
function collectUniqueCostEntries(files) {
  const seen = new Set();
  const unique = [];
  for (const file of files) {
    for (const entry of readTranscriptCostEntries(file)) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      unique.push(entry);
    }
  }
  return unique;
}

function summarizeCostEntries(entries) {
  let usd = 0;
  let tokens = 0;
  let unpricedTokens = 0;
  for (const entry of entries) {
    tokens += entry.tokens;
    if (entry.usd === null) unpricedTokens += entry.tokens;
    else usd += entry.usd;
  }
  return { usd, tokens, unpricedTokens };
}

function buildMonthlyCosts() {
  const byMonth = new Map();
  for (const entry of collectUniqueCostEntries(listJsonlFilesRecursively(CLAUDE_PROJECTS_DIR))) {
    if (!byMonth.has(entry.month)) byMonth.set(entry.month, []);
    byMonth.get(entry.month).push(entry);
  }
  return [...byMonth.entries()]
    .sort(([a], [b]) => (a < b ? 1 : -1))
    .map(([month, entries]) => {
      const byModel = new Map();
      for (const entry of entries) {
        if (!byModel.has(entry.model)) byModel.set(entry.model, []);
        byModel.get(entry.model).push(entry);
      }
      return {
        month,
        ...summarizeCostEntries(entries),
        byModel: [...byModel.entries()]
          .map(([model, list]) => {
            const { usd, tokens } = summarizeCostEntries(list);
            return { model, usd, tokens };
          })
          .sort((a, b) => b.usd - a.usd),
      };
    });
}

function listTranscriptWithSubagents(transcriptPath) {
  const subagentsDir = path.join(transcriptPath.replace(/\.jsonl$/, ''), 'subagents');
  return [transcriptPath, ...listJsonlFilesRecursively(subagentsDir)];
}

// ジョブは`claude rm`や自動掃除で消えるがtranscriptは残るため、読めた時点のパスをsessionsへ控えておき、消えた後も集計できるようにする。
function rememberTranscriptPaths(file, sessionsMap) {
  let changed = false;
  for (const session of Object.values(sessionsMap)) {
    if (!session || !session.jobId) continue;
    const jobState = readJobState(session.jobId);
    const livePath = jobState && jobState.linkScanPath;
    if (livePath && livePath !== session.transcriptPath) {
      session.transcriptPath = livePath;
      changed = true;
    }
  }
  if (changed) writeFileAtomic(sessionsFilePath(file), JSON.stringify(sessionsMap));
}

function buildCardCosts(file) {
  const sessionsMap = readSessionsMap(file);
  rememberTranscriptPaths(file, sessionsMap);
  const cards = {};
  for (const [groupId, session] of Object.entries(sessionsMap)) {
    const transcriptPath = session && session.transcriptPath;
    if (!transcriptPath || !fs.existsSync(transcriptPath)) continue;
    cards[groupId] = summarizeCostEntries(collectUniqueCostEntries(listTranscriptWithSubagents(transcriptPath)));
  }
  return cards;
}

function buildDoneCardCosts() {
  const cards = [];
  for (const file of listTodoFiles()) {
    const costs = buildCardCosts(file);
    const board = parseBoard(fs.readFileSync(path.join(TODO_DIR, file), 'utf-8'));
    const rows = [];
    for (const column of board.columns) {
      for (const group of column.groups) {
        if (group.done && costs[group.id]) rows.push({ file, groupId: group.id, column: column.name, title: group.title, ...costs[group.id] });
      }
    }
    cards.push(...rows.sort((x, y) => y.usd - x.usd));
  }
  return cards;
}

function readGlobalClaudeSettings() {
  try {
    const { model, effortLevel, modelSettings } = JSON.parse(fs.readFileSync(CLAUDE_SETTINGS_PATH, 'utf-8'));
    return { model: model ?? null, effortLevel: effortLevel ?? null, modelSettings: modelSettings ?? null };
  } catch {
    return null;
  }
}

function sendLaunchFailure(res, err, cwd) {
  const stderr = String(err.stderr || '');
  if (stderr.includes('Workspace not trusted')) {
    return sendJson(res, 403, { error: 'workspace not trusted', cwd });
  }
  return sendJson(res, 500, { error: 'launch failed', detail: String(err.stderr || err.message || err) });
}

function isTrustableCwd(cwd) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return false;
  if (path.resolve(cwd) === SKILL_CWD) return fs.existsSync(SKILL_CWD);
  let real;
  try {
    real = fs.realpathSync(cwd);
  } catch {
    return false;
  }
  const root = fs.realpathSync(PROJECTS_ROOT);
  return (real === root || real.startsWith(root + path.sep)) && fs.statSync(real).isDirectory();
}


function readLaunchSettings() {
  try {
    const { model, effort } = JSON.parse(fs.readFileSync(LAUNCH_SETTINGS_PATH, 'utf-8'));
    return { model: model || '', effort: effort || '' };
  } catch {
    return { model: '', effort: '' };
  }
}

function isValidLaunchSettings({ model, effort }) {
  return (!model || MODEL_PATTERN.test(model)) && (!effort || EFFORT_LEVELS.includes(effort));
}

// 送信欄で選んだ値（文字列で来た項目のみ）を保存済みの設定より優先する。空文字は「フラグを付けない」。
function resolveLaunchSettings(payload) {
  const saved = readLaunchSettings();
  return {
    model: typeof payload.model === 'string' ? payload.model.trim() : saved.model,
    effort: typeof payload.effort === 'string' ? payload.effort : saved.effort,
  };
}

function buildLaunchSettingArgs({ model, effort }) {
  return [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])];
}

// `file`と`groupId`の組ごとの起動処理中ロック。
const activeLaunchKeys = new Set();

function buildLaunchLockKey(file, groupId) {
  return `${file}::${groupId}`;
}

function listTodoFiles() {
  return fs.readdirSync(TODO_DIR)
    .filter((name) => /^todo-\d{4}-\d{2}-\d{2}\.md$/.test(name))
    .sort()
    .reverse();
}

function isValidTodoFile(file) {
  return /^todo-\d{4}-\d{2}-\d{2}\.md$/.test(file);
}

function orderFilePath(file) {
  return path.join(DATA_DIR, `order-${file.replace(/\.md$/, '')}.json`);
}

function commentsFilePath(file) {
  return path.join(DATA_DIR, `comments-${file.replace(/\.md$/, '')}.json`);
}

function sessionsFilePath(file) {
  return path.join(DATA_DIR, `sessions-${file.replace(/\.md$/, '')}.json`);
}

function globalCommentsFilePath(file) {
  return path.join(DATA_DIR, `global-comments-${file.replace(/\.md$/, '')}.json`);
}

// 書き込み途中で落ちても、元のファイルが半端な内容で残らないように一時ファイルから置き換える。
function writeFileAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, data);
  fs.renameSync(tmpPath, filePath);
}

// data/ の記録が壊れていたとき、空として扱って上書きすると紐付けが黙って消えるため、退避して画面に知らせる。
const dataWarnings = [];
function readDataJson(filePath, fallback) {
  if (!fs.existsSync(filePath)) return fallback;
  const text = fs.readFileSync(filePath, 'utf-8');
  try {
    return JSON.parse(text);
  } catch {
    if (!text.trim()) return fallback;
    const movedTo = `${filePath}.broken-${Date.now()}`;
    fs.renameSync(filePath, movedTo);
    dataWarnings.push({ file: path.basename(filePath), movedTo, at: new Date().toISOString() });
    if (dataWarnings.length > 20) dataWarnings.shift();
    return fallback;
  }
}

function readGlobalComments(file) {
  return readDataJson(globalCommentsFilePath(file), []);
}

// 日付から対象ファイルを解決する: カレントの todo-<date>.md → archives/<YYYYMMDD>/todo-<date>.md の順に探す。
function resolveFileForDate(dateStr) {
  const rootPath = path.join(TODO_DIR, `todo-${dateStr}.md`);
  if (fs.existsSync(rootPath)) return rootPath;
  const archivePath = path.join(TODO_DIR, 'archives', dateStr.replace(/-/g, ''), `todo-${dateStr}.md`);
  if (fs.existsSync(archivePath)) return archivePath;
  return null;
}

// dateStr を末尾とする直近14日分の完了グループ数を集計する（ファイルが無い日は 0/0）。
function buildHistory(dateStr, days = 14) {
  const end = new Date(`${dateStr}T00:00:00Z`);
  const history = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    const ds = d.toISOString().slice(0, 10);
    const filePath = resolveFileForDate(ds);
    let done = 0;
    let total = 0;
    if (filePath) {
      const board = parseBoard(fs.readFileSync(filePath, 'utf-8'));
      for (const column of board.columns) {
        for (const group of column.groups) {
          total++;
          if (group.done) done++;
        }
      }
    }
    history.push({ date: ds, done, total });
  }
  return history;
}

// 同一ファイル内でカード/グループIDを安定させるための簡易ハッシュ（djb2）
function hashId(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) + hash + str.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

// `→` より手前を実質的な内容とみなし、長ければ省略する（### 見出しが無いタスク用の簡易タイトル）
function shortTitle(text) {
  const cut = text.split('→')[0].trim();
  const base = cut.length > 0 ? cut : text;
  return base.length > 48 ? `${base.slice(0, 48)}…` : base;
}

// `## 列名` を列、`### 見出し` 配下のタスクを1グループ（=1カード）としてまとめる。
// `### 見出し` が無いタスクは、そのタスク自身を単独グループとして扱う。
function parseBoard(md) {
  const lines = md.split('\n');
  let title = '';
  const columns = [];
  let currentColumn = null;
  let groupsByTag = null;
  let currentTag = '';

  for (const line of lines) {
    const h1 = line.match(/^# (.+)/);
    const h2 = line.match(/^## (.+)/);
    const h3 = line.match(/^### (.+)/);
    const task = line.match(/^\s*- \[([ x])\] (.+)/);

    if (h1) {
      title = h1[1];
    } else if (h2) {
      currentColumn = { name: h2[1], groups: [] };
      groupsByTag = new Map();
      currentTag = '';
      columns.push(currentColumn);
    } else if (h3) {
      currentTag = h3[1];
      // タスクが0件のプロジェクトも消えないよう、見出しだけのカードも作る。
      if (currentColumn && !groupsByTag.has(currentTag)) {
        const group = { id: hashId(`${currentColumn.name}::group::${currentTag}`), title: currentTag, tasks: [] };
        groupsByTag.set(currentTag, group);
        currentColumn.groups.push(group);
      }
    } else if (task && currentColumn) {
      const done = task[1] === 'x';
      const rawText = task[2];
      const taskId = hashId(`${currentColumn.name}::${currentTag}::${rawText}`);

      // 行頭の `#<連番>` は todo.md 側での採番（採番ルールは todo-import skill 参照）。あれば拾って本文から外す。
      let text = rawText;
      let number = null;
      const numMatch = rawText.match(/^#(\d+)\s+(.+)/);
      if (numMatch) {
        number = parseInt(numMatch[1], 10);
        text = numMatch[2];
      }

      if (currentTag) {
        let group = groupsByTag.get(currentTag);
        if (!group) {
          group = {
            id: hashId(`${currentColumn.name}::group::${currentTag}`),
            title: currentTag,
            tasks: [],
          };
          groupsByTag.set(currentTag, group);
          currentColumn.groups.push(group);
        }
        group.tasks.push({ id: taskId, text, done, number });
      } else {
        currentColumn.groups.push({
          id: taskId,
          title: shortTitle(text),
          tasks: [{ id: taskId, text, done, number }],
        });
      }
    }
  }

  for (const column of columns) {
    for (const group of column.groups) {
      group.done = group.tasks.every((t) => t.done);
    }
  }

  return { title, columns };
}

// taskIdを`parseBoard`と同じ列/タグ走査で特定し、その行の`- [ ]`/`- [x]`をトグルする。
function toggleTaskLine(md, taskId) {
  const lines = md.split('\n');
  let currentColumnName = '';
  let currentTag = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h2 = line.match(/^## (.+)/);
    const h3 = line.match(/^### (.+)/);
    const task = line.match(/^(\s*- \[)([ x])(\] )(.+)$/);
    if (h2) {
      currentColumnName = h2[1];
      currentTag = '';
    } else if (h3) {
      currentTag = h3[1];
    } else if (task) {
      const rawText = task[4];
      if (hashId(`${currentColumnName}::${currentTag}::${rawText}`) === taskId) {
        const newMark = task[2] === 'x' ? ' ' : 'x';
        lines[i] = `${task[1]}${newMark}${task[3]}${rawText}`;
        return { md: lines.join('\n'), done: newMark === 'x', rawText };
      }
    }
  }
  return null;
}

// taskIdの行を本文差し替え（newText）または削除（newText=null）する。`#<連番> `と行末の出典パス・notionコメントは残す。
function rewriteTaskLine(md, taskId, newText) {
  const lines = md.split('\n');
  let currentColumnName = '';
  let currentTag = '';
  for (let i = 0; i < lines.length; i++) {
    const h2 = lines[i].match(/^## (.+)/);
    const h3 = lines[i].match(/^### (.+)/);
    const task = lines[i].match(/^(\s*- \[[ x]\] )(.+)$/);
    if (h2) {
      currentColumnName = h2[1];
      currentTag = '';
    } else if (h3) {
      currentTag = h3[1];
    } else if (task && hashId(`${currentColumnName}::${currentTag}::${task[2]}`) === taskId) {
      const rawText = task[2];
      if (newText == null) {
        lines.splice(i, 1);
      } else {
        const prefix = (rawText.match(/^#\d+\s+/) || [''])[0];
        const suffix = (rawText.match(/(?: → \/\S+\/docs\/tasks\/backlog\.md)?(?:\s*<!--\s*notion:[^>]*-->)?\s*$/) || [''])[0];
        lines[i] = `${task[1]}${prefix}${newText}${suffix}`;
      }
      return { md: lines.join('\n'), rawText };
    }
  }
  return null;
}

// backlog.md側の該当項目（タスク行＋継続行）を差し替え・削除する。1件に絞れなければnull。
function rewriteSourceItem(srcMd, aggCore, newText, srcPath) {
  const index = findSourceLine(srcMd, aggCore, srcPath);
  if (index == null) return null;
  const lines = srcMd.split('\n');
  let end = index + 1;
  while (end < lines.length && lines[end].trim() !== '' && !/^#{1,3} /.test(lines[end]) && !/^\s*- \[[ x]\] /.test(lines[end])) end++;
  if (newText == null) {
    lines.splice(index, end - index);
  } else {
    const task = lines[index].match(/^(\s*- \[[ x]\] )(#\d+\s+)?(.+)$/);
    const notion = (task[3].match(/\s*<!--\s*notion:[^>]*-->\s*$/) || [''])[0];
    lines.splice(index, end - index, `${task[1]}${task[2] || ''}${newText}${notion}`);
  }
  return lines.join('\n');
}

// 集約ファイルのタスク行から、todo-importが埋め込んだ元`docs/tasks/todo.md`への絶対パスを抽出する。
function extractSourcePath(rawText) {
  const m = rawText.match(/ → (\/\S+\/docs\/tasks\/backlog\.md)(?:\s*<!--\s*notion:[^>]*-->)?\s*$/);
  return m ? m[1] : null;
}

// `#<連番> `プレフィックス・埋め込みパス・notionコメントを取り除き、元ファイルの行テキストと
// 比較可能な形にする（todo-importが元テキストをそのまま先頭に連結する仕様を前提にした前方一致用）。
function computeAggCore(rawText) {
  const withoutNumber = rawText.replace(/^#\d+\s+/, '');
  const withoutPath = withoutNumber.replace(/ → \/\S+\/docs\/tasks\/backlog\.md(?:\s*<!--\s*notion:[^>]*-->)?\s*$/, '');
  return withoutPath.replace(/\s*<!--\s*notion:[^>]*-->\s*$/, '').trim();
}

// todo ファイルからは転記元基準の相対リンクを辿れないため、転記・突き合わせの前に絶対パスへ揃える。
function absolutizeLinks(text, backlogPath) {
  return text.replace(/\]\((?![a-z][a-z0-9+.-]*:|\/|#)([^)\s]+)\)/gi,
    (_, rel) => `](${path.resolve(path.dirname(backlogPath), rel)})`);
}

// 元ファイル内でaggCoreの前方一致になる行を探し、1件に絞れた場合のみ行番号を返す。
function findSourceLine(srcMd, aggCore, srcPath) {
  const lines = srcMd.split('\n');
  const candidates = [];
  for (let i = 0; i < lines.length; i++) {
    const task = lines[i].match(/^(\s*- \[)([ x])(\] )(.+)$/);
    if (!task) continue;
    const srcCore = task[4]
      .replace(/^#\d+\s+/, '')
      .replace(/\s*<!--\s*notion:[^>]*-->\s*$/, '')
      .trim();
    if (srcCore && (aggCore.startsWith(srcCore) || aggCore.startsWith(absolutizeLinks(srcCore, srcPath)))) candidates.push(i);
  }
  return candidates.length === 1 ? candidates[0] : null;
}

// todo-importが機械的に列挙した定型文のみのタスク本文（記載が薄いカードの判定に使う）。
const THIN_TASK_TEXTS = ['タスク細分化を行う'];

// タスク本文から、todo-importが埋め込んだ末尾の絶対パス・notionコメントを取り除く。
function stripEmbeddedSuffix(text) {
  return text
    .replace(/ → \/\S+\/docs\/tasks\/backlog\.md(?:\s*<!--\s*notion:[^>]*-->)?\s*$/, '')
    .replace(/\s*<!--\s*notion:[^>]*-->\s*$/, '')
    .trim();
}

// グループの全タスクが定型文のみで構成されている（＝カードの内容が薄い）かを判定する。
function isThinGroup(group) {
  return group.tasks.length > 0 &&
    group.tasks.every((t) => THIN_TASK_TEXTS.includes(stripEmbeddedSuffix(t.text)));
}

// 薄いカードのプロジェクト説明を探す先のディレクトリを解決する（`resolveLaunchCwd`とは別関数、
// セッション起動先の解決には影響させない）。列名配下に、カードタイトル（`▸`前半）と同名の
// ディレクトリ、または`名前（親ディレクトリ名）`表記を分解した`親/名前`を探す。
function resolveProjectHintDir(columnName, groupTitle) {
  if (!isSafePathSegment(columnName)) return null;
  const base = path.join(PROJECTS_ROOT, columnName);
  if (!fs.existsSync(base)) return null;
  const segment = (groupTitle || '').split('▸')[0].trim();
  if (!segment) return null;
  const candidates = [path.join(base, segment)];
  const paren = segment.match(/^(.+?)（(.+?)）$/);
  if (paren) candidates.push(path.join(base, paren[2].trim(), paren[1].trim()));
  for (const candidate of candidates) {
    if (!isInsideProjectsRoot(candidate)) continue;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) return candidate;
  }
  return null;
}

const PROJECT_HINT_FILES = ['README.md', 'docs/specs/spec.md', 'SPEC.md', 'REQ.md'];

// プロジェクト説明ファイルを順に探し、先頭の見出し行を飛ばした最初の本文行を一言ヒントとして返す。
function readProjectHint(dir) {
  for (const rel of PROJECT_HINT_FILES) {
    const filePath = path.join(dir, rel);
    if (!fs.existsSync(filePath)) continue;
    const lines = fs.readFileSync(filePath, 'utf-8').split('\n');
    let i = 0;
    while (i < lines.length && (lines[i].trim() === '' || lines[i].trim().startsWith('#'))) i++;
    if (i < lines.length && lines[i].trim()) return truncate(lines[i].trim(), 60);
  }
  return null;
}

// 薄いカードにのみ`projectHint`を付与する。見つからなければ何も付けない。
function attachProjectHints(board) {
  for (const column of board.columns) {
    for (const group of column.groups) {
      if (!isThinGroup(group)) continue;
      const dir = resolveProjectHintDir(column.name, group.title);
      const hint = dir ? readProjectHint(dir) : null;
      if (hint) group.projectHint = hint;
    }
  }
  return board;
}

function applyColumnOrder(board) {
  const order = readDataJson(COLUMN_ORDER_PATH, null);
  if (!Array.isArray(order)) return board;
  const rank = new Map(order.map((name, i) => [name, i]));
  const rankOf = (column) => (rank.has(column.name) ? rank.get(column.name) : order.length);
  // Array.prototype.sortは安定なので、記録に無い列同士は元の順を保つ。
  board.columns = [...board.columns].sort((a, b) => rankOf(a) - rankOf(b));
  return board;
}

function readInbox() {
  const memos = readDataJson(INBOX_PATH, []);
  return Array.isArray(memos) ? memos : [];
}

function writeInbox(memos) {
  writeFileAtomic(INBOX_PATH, JSON.stringify(memos, null, 2));
}

function formatInboxStamp(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function slugifyInboxTitle(title) {
  const slug = title.replace(/[^\p{L}\p{N}-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 30).replace(/-$/, '');
  return slug || 'memo';
}

function createMemoDir(backlogPath, title) {
  const inboxRoot = path.join(path.dirname(backlogPath), 'inbox');
  const base = `${formatInboxStamp(new Date())}-${slugifyInboxTitle(title)}`;
  let dir = path.join(inboxRoot, base);
  for (let n = 2; fs.existsSync(dir); n++) dir = path.join(inboxRoot, `${base}-${n}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// 本文中の `[添付] <絶対パス>` のうちメモ自身の添付だけを memo.md の隣へコピーし、相対リンクに置き換える。
function moveInboxMemo(memo, title, backlogPath) {
  const dir = createMemoDir(backlogPath, title);

  let ownAttachmentsDir;
  try {
    ownAttachmentsDir = fs.realpathSync(path.join(INBOX_ATTACHMENTS_DIR, memo.id)) + path.sep;
  } catch {
    ownAttachmentsDir = null;
  }
  const copied = [];
  const body = memo.text.replace(/\[添付\] (\S+)/g, (whole, src) => {
    let real;
    try {
      real = fs.realpathSync(path.resolve(src));
    } catch {
      return whole;
    }
    if (!ownAttachmentsDir || !real.startsWith(ownAttachmentsDir)) return whole;
    const name = path.basename(real);
    fs.copyFileSync(real, path.join(dir, name));
    copied.push(name);
    return `[添付] [${name}](${encodeURI(name)})`;
  }).trim();
  const sections = [`# ${title}`, '', body, ''];
  if (copied.length) sections.push('## 添付', '', ...copied.map((n) => `- [${n}](${encodeURI(n)})`), '');
  const memoPath = path.join(dir, 'memo.md');
  writeFileAtomic(memoPath, sections.join('\n'));

  const srcMd = fs.readFileSync(backlogPath, 'utf-8');
  const maxNum = findMaxTaskNumber(srcMd);
  const number = maxNum > 0 ? maxNum + 1 : null;
  const rel = path.relative(path.dirname(backlogPath), memoPath).split(path.sep).join('/');
  const line = `- [ ] ${number != null ? `#${number} ` : ''}${title} → [memo.md](${rel})`;
  writeFileAtomic(backlogPath, (srcMd === '' || srcMd.endsWith('\n') ? srcMd : `${srcMd}\n`) + `${line}\n`);
  return { memoPath, number };
}

function readColumnFavorites() {
  const favorites = readDataJson(COLUMN_FAVORITES_PATH, []);
  return Array.isArray(favorites) ? favorites : [];
}

function applyColumnFavorites(board) {
  const favorites = new Set(readColumnFavorites());
  const columns = board.columns.map((column) => ({ ...column, favorite: favorites.has(column.name) }));
  board.columns = [...columns.filter((c) => c.favorite), ...columns.filter((c) => !c.favorite)];
  return board;
}

function applySavedOrder(board, file) {
  const saved = readDataJson(orderFilePath(file), null);
  if (!saved || typeof saved !== 'object') return board;
  for (const column of board.columns) {
    const savedIds = saved[column.name];
    if (!Array.isArray(savedIds)) continue;
    const byId = new Map(column.groups.map((g) => [g.id, g]));
    const ordered = savedIds.map((id) => byId.get(id)).filter(Boolean);
    const remaining = column.groups.filter((g) => !savedIds.includes(g.id));
    column.groups = [...ordered, ...remaining];
  }
  return board;
}

function readCommentsMap(file) {
  return readDataJson(commentsFilePath(file), {});
}

function attachComments(board, file) {
  const commentsMap = readCommentsMap(file);
  for (const column of board.columns) {
    for (const group of column.groups) {
      group.comments = commentsMap[group.id] || [];
    }
  }
  return board;
}

function readSessionsMap(file) {
  return readDataJson(sessionsFilePath(file), {});
}




const UUID_JSONL_PATTERN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

function sessionIdFromTranscriptPath(transcriptPath) {
  const m = transcriptPath ? path.basename(transcriptPath).match(UUID_JSONL_PATTERN) : null;
  return m ? m[1] : null;
}

// ジョブが消えた後もログ・資料を見られるよう、sessionsに控えたtranscriptPathを探す。
function findRememberedTranscriptPath(jobId) {
  if (!fs.existsSync(DATA_DIR)) return null;
  for (const name of fs.readdirSync(DATA_DIR)) {
    const m = name.match(/^sessions-(todo-\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    for (const linked of Object.values(readSessionsMap(`${m[1]}.md`))) {
      const found = linked && [linked, ...(linked.history || [])].find((s) => s.jobId === jobId && s.transcriptPath);
      if (found) return found.transcriptPath;
    }
  }
  return null;
}

function resolveTranscriptPath(jobId) {
  const jobState = readJobState(jobId);
  const candidate = (jobState && jobState.linkScanPath) || findRememberedTranscriptPath(jobId);
  return candidate && fs.existsSync(candidate) ? candidate : null;
}

// CLIを待っている間に別カードの起動やポーリングが同じファイルへ書くため、待った後に読み直して該当カードだけを書き換える。
// keepPreviousは別の会話への差し替え（新規セッション・分岐）のときだけ立てる。返信のコピーは同じ会話の継続なので履歴に積まない。
function updateSessionEntry(file, groupId, entry, { keepPrevious = false, replaceJobId = null } = {}) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const sessionsMap = readSessionsMap(file);
  const previous = sessionsMap[groupId];
  const history = (previous && previous.history) || [];
  const historyIndex = replaceJobId ? history.findIndex((h) => h.jobId === replaceJobId) : -1;
  if (historyIndex >= 0) {
    history[historyIndex] = { ...history[historyIndex], ...entry, launchedAt: history[historyIndex].launchedAt || entry.launchedAt };
    writeFileAtomic(sessionsFilePath(file), JSON.stringify(sessionsMap));
    return;
  }
  if (keepPrevious && previous && previous.jobId && previous.jobId !== entry.jobId) {
    const { history: _history, notifiedAt: _notifiedAt, ...archived } = previous;
    if (!archived.transcriptPath) archived.transcriptPath = resolveTranscriptPath(previous.jobId) || undefined;
    history.push(archived);
  }
  sessionsMap[groupId] = history.length ? { ...entry, history } : entry;
  writeFileAtomic(sessionsFilePath(file), JSON.stringify(sessionsMap));
}

// `claude rm`はworktreeも消すが、継続先のジョブが同じworktreeで作業を続けるため、worktreeに入ったジョブは消さない。
// システムプロンプトのツール一覧にも`"name":"EnterWorktree"`が出るため、assistantのtool_useだけを見る。
function transcriptUsedWorktree(transcriptPath) {
  let text;
  try {
    text = fs.readFileSync(transcriptPath, 'utf-8');
  } catch {
    return false;
  }
  return text.split('\n').some((line) => {
    if (!line.includes('EnterWorktree')) return false;
    try {
      const obj = JSON.parse(line);
      const content = obj.type === 'assistant' && obj.message && obj.message.content;
      return Array.isArray(content) && content.some((b) => b.type === 'tool_use' && b.name === 'EnterWorktree');
    } catch {
      return false;
    }
  });
}

function listCardSessions(linked) {
  return linked && linked.jobId ? [linked, ...(linked.history || [])] : [];
}

// 現在のセッションを外したときは、残りのうち最後に起動したもの（historyの末尾）を現在にする。
function removeCardSession(file, groupId, jobId) {
  const sessionsMap = readSessionsMap(file);
  const linked = sessionsMap[groupId];
  if (!listCardSessions(linked).some((s) => s.jobId === jobId)) return false;
  const history = (linked.history || []).filter((h) => h.jobId !== jobId);
  let next;
  if (linked.jobId === jobId) {
    const promoted = history.pop();
    next = promoted ? { ...promoted, ...(history.length ? { history } : {}) } : null;
  } else {
    const { history: _history, ...current } = linked;
    next = history.length ? { ...current, history } : current;
  }
  if (next) sessionsMap[groupId] = next;
  else delete sessionsMap[groupId];
  writeFileAtomic(sessionsFilePath(file), JSON.stringify(sessionsMap));
  return true;
}

function isSessionBusy(jobId) {
  const jobState = readJobState(jobId);
  return !!jobState && jobState.state === 'working';
}

function isValidProjectName(name) {
  return typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
}

// `<change-name>` の雛形は /init-change が変更ごとに複製する元なので、プロジェクト作成時には置かない。
function copySddTemplate(projectDir) {
  fs.cpSync(path.join(PROJECTS_ROOT, '_templates', 'dev'), projectDir, {
    recursive: true,
    force: false,
    filter: (src) => !src.includes('<change-name>'),
  });
  fs.mkdirSync(path.join(projectDir, 'docs', 'changes'), { recursive: true });
}

// 列名・見出しはブラウザから届く値なので、`..` や区切り文字でプロジェクト置き場の外を指せないようにする。
function isSafePathSegment(name) {
  return typeof name === 'string' && name !== '' && !/[\\/\0]|^\.\.?$/.test(name);
}

function isInsideProjectsRoot(p) {
  return path.resolve(p).startsWith(PROJECTS_ROOT + path.sep);
}

// カードのコメント欄からセッションを起動する先のディレクトリを解決する。
// 列名＝サブプロジェクト名の規約（todo-import skill）を前提に、カードタイトルの
// `▸` 前半がサブプロジェクト配下の実在ディレクトリ名ならそちらを優先する。
function resolveLaunchCwd(columnName, groupTitle) {
  if (!isSafePathSegment(columnName)) return null;
  const base = path.join(PROJECTS_ROOT, columnName);
  if (!fs.existsSync(base)) return null;
  const segment = (groupTitle || '').split('▸')[0].trim();
  if (segment && segment !== columnName && isSafePathSegment(segment)) {
    const nested = path.join(base, segment);
    if (fs.existsSync(nested)) return nested;
  }
  return base;
}

// 「+」追加の書き込み先候補。直下に無ければ配下を todo-import と同じ範囲で探し、複数あれば呼び出し側で選ばせる。
function listBacklogTargets(targetDir) {
  const direct = path.join(targetDir, 'docs', 'tasks', 'backlog.md');
  if (fs.existsSync(direct)) return [direct];
  return findBacklogFiles(targetDir);
}

// backlog.md は1項目=1行で突合するため、改行は todo-import の継続行連結と同じく空白にまとめる。
function normalizeTaskText(text) {
  return typeof text === 'string' ? text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join(' ') : '';
}

// backlog.md内の`#<N>`採番の最大値を返す（1件も無ければ0＝この対象ファイルは無番号運用とみなす）。
function findMaxTaskNumber(md) {
  let max = 0;
  for (const line of md.split('\n')) {
    const m = line.match(/^\s*- \[[ x]\] #(\d+)\b/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max;
}

// 集約ファイル内の`## columnName`→`### headingText`セクション末尾（次の見出しの手前）に
// タスク行を1行挿入する。該当セクションが見つからなければnullを返す（新設はしない）。
function insertTaskUnderHeading(md, columnName, headingText, newLine) {
  const lines = md.split('\n');
  let inColumn = false;
  let headingIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const h2 = lines[i].match(/^## (.+)/);
    const h3 = lines[i].match(/^### (.+)/);
    if (h2) inColumn = h2[1] === columnName;
    if (inColumn && h3 && h3[1] === headingText) {
      headingIndex = i;
      break;
    }
  }
  if (headingIndex === -1) return null;
  let insertAt = lines.length;
  for (let i = headingIndex + 1; i < lines.length; i++) {
    if (/^## /.test(lines[i]) || /^### /.test(lines[i])) {
      insertAt = i;
      break;
    }
  }
  while (insertAt > headingIndex + 1 && lines[insertAt - 1].trim() === '') insertAt--;
  lines.splice(insertAt, 0, newLine);
  return lines.join('\n');
}

// 集約ファイル内の`## columnName`見出い直後にタスク行を1行挿入する（見出し無しの単発カードとして
// 解釈させるため、`###`より前に置く。parseBoardのcurrentTagは直近の`###`を次の`##`まで引き継ぐ）。
// 列自体が見つからなければ`## columnName`ごと末尾に新設する。
function insertStandaloneTaskAfterColumnHeading(md, columnName, newLine) {
  const lines = md.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const h2 = lines[i].match(/^## (.+)/);
    if (h2 && h2[1] === columnName) {
      lines.splice(i + 1, 0, newLine);
      return lines.join('\n');
    }
  }
  const sep = md.endsWith('\n') ? '' : '\n';
  return `${md}${sep}\n## ${columnName}\n${newLine}\n`;
}

const SYNC_SKIP_DIRS = new Set(['node_modules', '.git', 'archives', '.claude']);

// todo-import の `find -maxdepth 6 -path "*/docs/tasks/backlog.md"` と同じ範囲を列ディレクトリ配下で探す。
function findBacklogFiles(dir, depth = 0) {
  if (depth > 6) return [];
  const found = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || SYNC_SKIP_DIRS.has(entry.name)) continue;
    const child = path.join(dir, entry.name);
    const candidate = path.join(child, 'tasks', 'backlog.md');
    if (entry.name === 'docs' && fs.existsSync(candidate)) found.push(candidate);
    found.push(...findBacklogFiles(child, depth + 1));
  }
  return found.sort();
}

const STATUS_HEADING_RE = /^(進行中|未着手|保留|完了)/;
const NOTION_RE = /\s*<!--\s*notion:([^>\s]*)\s*-->/;

// todo-import Step1 と同じ規則で backlog.md の項目を取り出す（継続行は空白で連結して1行にする）。
function parseBacklogItems(md, backlogPath) {
  const items = [];
  let heading = '';
  let current = null;
  for (const line of md.split('\n')) {
    const h = line.match(/^#{2,3} (.+)/);
    const task = line.match(/^\s*- \[([ x])\] (.+)/);
    if (h || task || line.trim() === '' || /^# /.test(line) || line.trim().startsWith('<!--')) current = null;
    if (h) {
      // 状態名（進行中・未着手等）だけのカード名では中身が分からないため、状態見出しは見出し文脈にしない。
      const text = h[1].trim();
      heading = STATUS_HEADING_RE.test(text) ? '' : text;
    } else if (task) {
      const numMatch = task[2].match(/^#(\d+)\s+(.+)/);
      const first = numMatch ? numMatch[2] : task[2];
      const notion = first.match(NOTION_RE);
      current = {
        done: task[1] === 'x',
        heading,
        number: numMatch ? parseInt(numMatch[1], 10) : null,
        first: absolutizeLinks(first.replace(NOTION_RE, '').trim(), backlogPath),
        rest: [],
        notionId: notion ? notion[1] : null,
      };
      items.push(current);
    } else if (current) {
      current.rest.push(absolutizeLinks(line.trim(), backlogPath));
    }
  }
  return items;
}

// 集約行（`- [ ] #N 本文 → /abs/backlog.md <!-- notion:id -->`）を突合用に分解する。
function parseAggLine(line) {
  const task = line.match(/^- \[([ x])\] (.+)$/);
  if (!task) return null;
  const numMatch = task[2].match(/^#(\d+)\s+(.+)/);
  const body = numMatch ? numMatch[2] : task[2];
  const notion = body.match(NOTION_RE);
  const withoutNotion = body.replace(NOTION_RE, '');
  const source = withoutNotion.match(/ → (\S*docs\/tasks\/backlog\.md)\s*$/);
  const core = withoutNotion.replace(/ → \S*docs\/tasks\/backlog\.md\s*$/, '').trim();
  return {
    done: task[1] === 'x', number: numMatch ? parseInt(numMatch[1], 10) : null, core,
    notionId: notion ? notion[1] : null, source: source ? source[1] : null,
  };
}

// `## columnName` 節を backlog.md から作り直した md を返す（規則は spec 1.14）。
function syncColumnSection(md, columnName, columnDir) {
  const sources = findBacklogFiles(columnDir).map((p) => {
    const projectDir = path.dirname(path.dirname(path.dirname(p)));
    return { path: p, project: path.basename(projectDir), parent: path.basename(path.dirname(projectDir)) };
  });
  const nameCount = new Map();
  for (const s of sources) nameCount.set(s.project, (nameCount.get(s.project) || 0) + 1);

  const lines = md.split('\n');
  let start = lines.indexOf(`## ${columnName}`);
  let end;
  if (start === -1) {
    start = lines.length;
    end = lines.length;
  } else {
    end = lines.findIndex((l, i) => i > start && /^## /.test(l));
    if (end === -1) end = lines.length;
  }

  // 見出しの外の行はカード名 '' として扱う。
  const existing = [];
  let card = '';
  for (const line of lines.slice(start + 1, end)) {
    const h3 = line.match(/^### (.+)/);
    if (h3) { card = h3[1]; continue; }
    if (line.trim() === '') continue;
    existing.push({ card, line, agg: parseAggLine(line), state: null });
  }
  const maxNumber = new Map();
  for (const e of existing) {
    if (!e.agg || e.agg.number == null) continue;
    const p = e.card.split(' ▸ ')[0];
    maxNumber.set(p, Math.max(maxNumber.get(p) || 0, e.agg.number));
  }

  // 見出し無しの行は `###` より前に置かないと直前のカードに吸収されるため、'' を先頭に確保する。
  const out = new Map([['', []]]);
  const push = (cardTitle, line) => {
    if (!out.has(cardTitle)) out.set(cardTitle, []);
    out.get(cardTitle).push(line);
  };
  let openCount = 0;
  for (const src of sources) {
    const project = nameCount.get(src.project) > 1 ? `${src.project}（${src.parent}）` : src.project;
    const backlogMd = fs.readFileSync(src.path, 'utf-8');
    for (const item of parseBacklogItems(backlogMd, src.path)) {
      const match = existing.find((e) => !e.state && e.agg &&
        ((item.notionId && e.agg.notionId === item.notionId) || (item.first && e.agg.core.startsWith(item.first))));
      if (item.done) {
        if (match) match.state = 'done';
        continue;
      }
      // ボード上で完了にした行は、backlog.md への書き戻しが漏れていても未完了に戻さない。
      if (match && match.agg.done) {
        match.state = 'done';
        continue;
      }
      if (match) match.state = 'replaced';
      openCount++;
      let number = item.number ?? (match && match.agg.number);
      if (number == null) number = Math.max(maxNumber.get(project) || 0, findMaxTaskNumber(backlogMd)) + 1;
      maxNumber.set(project, Math.max(maxNumber.get(project) || 0, number));
      const text = [item.first, ...item.rest].filter(Boolean).join(' ');
      const notion = item.notionId ? ` <!-- notion:${item.notionId} -->` : '';
      push(item.heading ? `${project} ▸ ${item.heading}` : project, `- [ ] #${number} ${text} → ${src.path}${notion}`);
    }
  }
  const syncedPaths = new Set(sources.map((s) => s.path));
  // 同期対象外の backlog.md は、その中にまだ同じ未完了項目があるかを見て判定する。
  const isStillInBacklog = (agg) => {
    const p = path.resolve(columnDir, agg.source);
    if (syncedPaths.has(p) || !fs.existsSync(p)) return false;
    return parseBacklogItems(fs.readFileSync(p, 'utf-8'), p).some((item) => !item.done &&
      ((item.notionId && agg.notionId === item.notionId) || (item.first && agg.core.startsWith(item.first))));
  };
  for (const e of existing) {
    if (e.state === 'replaced') continue;
    // 継続行が単独の行として転記された残骸。
    if (!e.agg && / → \S*docs\/tasks\/backlog\.md(?:\s*<!--.*?-->)?\s*$/.test(e.line)) continue;
    if (!e.state && e.agg && !e.agg.done && e.agg.source && !isStillInBacklog(e.agg)) continue;
    push(e.card, e.state === 'done' ? e.line.replace(/^- \[ \]/, '- [x]') : e.line);
  }

  const emptyProjects = new Set();
  for (const src of sources) {
    const project = nameCount.get(src.project) > 1 ? `${src.project}（${src.parent}）` : src.project;
    const hasCard = [...out].some(([t, ls]) => ls.length > 0 && (t === project || t.startsWith(`${project} ▸ `)));
    if (!hasCard) { emptyProjects.add(project); if (!out.has(project)) out.set(project, []); }
  }

  const section = [`## ${columnName}`, ''];
  for (const [cardTitle, cardLines] of out) {
    if (cardLines.length === 0 && !emptyProjects.has(cardTitle)) continue;
    if (cardTitle) section.push(`### ${cardTitle}`);
    section.push(...cardLines, '');
  }
  const before = lines.slice(0, start);
  if (end === lines.length && before.length && before[before.length - 1].trim() !== '') before.push('');
  return { md: [...before, ...section, ...lines.slice(end)].join('\n'), items: openCount };
}

// 区切りの ` → ` が題名にあるとビューアがそこで題名を切るため取り除く（todo-format）。1件でも題名が無ければ分割失敗として扱う。
function normalizeSplitTasks(tasks) {
  if (!Array.isArray(tasks) || !tasks.length) return null;
  const normalized = tasks.map((t) => ({
    title: normalizeTaskText(t && t.title).replace(/\s*→\s*/g, ' ').trim(),
    steps: (t && Array.isArray(t.steps) ? t.steps : []).map(normalizeTaskText).filter(Boolean),
  }));
  return normalized.every((t) => t.title) ? normalized : null;
}

// 列同期は同じ見出しの行を1カードにまとめ、状態見出しはカード名に使わないため、どちらにも当たらない見出しにする。
function uniqueCardHeading(title, used) {
  const base = STATUS_HEADING_RE.test(title) ? `「${title}」` : title;
  let heading = base;
  for (let n = 2; used.has(heading); n++) heading = `${base}（${n}）`;
  used.add(heading);
  return heading;
}

function appendSplitTasks(backlogPath, tasks, request, isNewProject) {
  const srcMd = fs.readFileSync(backlogPath, 'utf-8');
  const used = new Set([...srcMd.matchAll(/^#{2,3} (.+)/gm)].map((m) => m[1].trim()));
  const maxNum = findMaxTaskNumber(srcMd);
  const isNumbered = maxNum > 0 || isNewProject;
  const cards = [];
  const blocks = tasks.map(({ title, steps }, i) => {
    const memoPath = path.join(createMemoDir(backlogPath, title), 'memo.md');
    const stepLines = steps.length ? ['## 手順', '', ...steps.map((s) => `- [ ] ${s}`), ''] : [];
    writeFileAtomic(memoPath, [`# ${title}`, '', ...stepLines, '## 依頼文', '', request, ''].join('\n'));
    const number = isNumbered ? maxNum + 1 + i : null;
    cards.push({ number, text: title });
    const rel = path.relative(path.dirname(backlogPath), memoPath).split(path.sep).join('/');
    return `### ${uniqueCardHeading(title, used)}\n- [ ] ${number != null ? `#${number} ` : ''}${title} → [memo.md](${rel})`;
  });
  const doneAt = srcMd.search(/^## 完了/m);
  const before = (doneAt >= 0 ? srcMd.slice(0, doneAt) : srcMd).trimEnd();
  const after = doneAt >= 0 ? `\n${srcMd.slice(doneAt)}` : '';
  writeFileAtomic(backlogPath, `${before ? `${before}\n\n` : ''}${blocks.join('\n\n')}\n${after}`);
  return cards;
}

function findMemoPath(taskText) {
  const m = taskText.match(/\]\((\/[^)]+\/docs\/tasks\/inbox\/[^/)]+\/memo\.md)\)/);
  return m && fs.existsSync(m[1]) && isUnderProjectsRoot(m[1]) ? m[1] : null;
}

function parseSteps(md) {
  const steps = [];
  let inSteps = false;
  for (const [line, content] of md.split('\n').entries()) {
    if (/^## /.test(content)) {
      if (inSteps) break;
      inSteps = /^## 手順\s*$/.test(content);
    }
    const m = inSteps && content.match(/^- \[([ x])\] (.+)/);
    if (m) steps.push({ line, text: m[2].trim(), done: m[1] === 'x' });
  }
  return steps;
}

const toPublicStep = ({ text, done }) => ({ text, done });

function attachSteps(board) {
  for (const task of board.columns.flatMap((c) => c.groups).flatMap((g) => g.tasks)) {
    const memoPath = findMemoPath(task.text);
    const steps = memoPath ? parseSteps(fs.readFileSync(memoPath, 'utf-8')) : [];
    if (steps.length) task.steps = steps.map(toPublicStep);
  }
  return board;
}

function isUnderProjectsRoot(p) {
  return fs.realpathSync(p).startsWith(fs.realpathSync(PROJECTS_ROOT) + path.sep);
}

const isMarkdownPath = (p) => p.toLowerCase().endsWith('.md');

function listMarkdownFiles(dir, depth, out, accept = isMarkdownPath) {
  if (depth < 0 || out.length >= 100) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listMarkdownFiles(full, depth - 1, out, accept);
    else if (entry.isFile() && accept(full) && out.length < 100) out.push(full);
  }
  return out;
}

// タスク本文のパス表記は書いた場所（サブプロジェクト・その親・projects直下）によって基準が違うため、
// 出典のディレクトリから上へさかのぼって最初に実在したものを採る。
function resolveDocRef(ref, base) {
  if (!ref || path.isAbsolute(ref)) return null;
  let dir = fs.existsSync(base) && fs.statSync(base).isDirectory() ? base : path.dirname(base);
  while (dir.startsWith(PROJECTS_ROOT)) {
    const candidate = path.resolve(dir, ref);
    if (fs.existsSync(candidate) && isUnderProjectsRoot(candidate)) {
      if (fs.statSync(candidate).isDirectory()) {
        return { path: candidate, kind: 'dir', docs: listMarkdownFiles(candidate, 2, [], (p) => !isLockedArtifact(p)) };
      }
      return { path: candidate, kind: 'file', docs: isLockedArtifact(candidate) ? [] : [candidate] };
    }
    if (dir === PROJECTS_ROOT) break;
    dir = path.dirname(dir);
  }
  return null;
}

// 開いているドキュメントから、同じ変更ディレクトリの資料とサブプロジェクトの大本specへ移れるようにする。
function findRelatedDocs(target) {
  let dir = path.dirname(target);
  while (dir.startsWith(PROJECTS_ROOT + path.sep)) {
    const specsDir = path.join(dir, 'docs', 'specs');
    if (fs.existsSync(specsDir) && fs.statSync(specsDir).isDirectory()) {
      const docs = [];
      const rel = path.relative(path.join(dir, 'docs', 'changes'), target).split(path.sep);
      const depth = rel[0] === 'archives' ? 2 : 1;
      if (rel[0] !== '..' && rel.length > depth) {
        listMarkdownFiles(path.join(dir, 'docs', 'changes', ...rel.slice(0, depth)), 2, docs);
      }
      return { root: dir, docs: docs.concat(listMarkdownFiles(specsDir, 0, [])) };
    }
    dir = path.dirname(dir);
  }
  return null;
}


const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));




function buildNewSessionPrompt(columnName, groupTitle, text) {
  return `「${columnName}」の「${groupTitle}」について、以下の指示を実行してください:\n\n${text}`;
}


function buildReplyPrompt(jobState, transcriptPath, text) {
  const pending = pendingQuestionsOf(jobState);
  let questions;
  if (pending) {
    questions = pending.map((q) => q.question).filter(Boolean);
  } else {
    let entries;
    try {
      entries = parseTranscriptEntries(transcriptPath);
    } catch {
      return text;
    }
    const last = entries[entries.length - 1];
    if (!last || last.kind !== 'tool_use' || last.name !== 'AskUserQuestion') return text;
    questions = [];
    try {
      questions = (JSON.parse(last.input).questions || []).map((q) => q.question).filter(Boolean);
    } catch {
      // 長すぎて切り詰められたinputは質問文を取り出せない。
    }
  }
  return questions.length ? `直前の質問「${questions.join(' / ')}」への回答: ${text}` : `直前の質問への回答: ${text}`;
}

function sessionInfoFor(linked) {
  if (!linked) return null;
  const jobState = readJobState(linked.jobId);
  const info = jobState
    ? { jobId: linked.jobId, state: jobState.state, tempo: jobState.tempo, detail: jobState.detail, updatedAt: jobState.updatedAt, questions: pendingQuestionsOf(jobState) }
    : { jobId: linked.jobId, state: 'unknown', tempo: null, detail: null, updatedAt: null, questions: null };
  if (linked.launchedAt) info.launchedAt = linked.launchedAt;
  if (linked.history && linked.history.length) {
    info.launchedAt = linked.launchedAt || null;
    info.history = linked.history.map((h) => ({ ...sessionInfoFor(h), launchedAt: h.launchedAt || null }));
  }
  return info;
}

function listCardLinkedSessions() {
  if (!fs.existsSync(DATA_DIR)) return [];
  const linkedSessions = [];
  for (const name of fs.readdirSync(DATA_DIR)) {
    const m = name.match(/^sessions-(todo-\d{4}-\d{2}-\d{2})\.json$/);
    if (!m) continue;
    const file = `${m[1]}.md`;
    for (const [groupId, linked] of Object.entries(readSessionsMap(file))) {
      if (linked && linked.jobId) linkedSessions.push({ file, groupId, linked });
    }
  }
  return linkedSessions;
}

function listAllSessions() {
  const cardByJobId = new Map(listCardLinkedSessions().flatMap(({ file, groupId, linked }) =>
    listCardSessions(linked).map((s) => [s.jobId, { file, groupId, linked: s }])));
  const sessions = [];
  const jobIds = fs.existsSync(CLAUDE_JOBS_DIR) ? fs.readdirSync(CLAUDE_JOBS_DIR) : [];
  for (const jobId of jobIds) {
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(CLAUDE_JOBS_DIR, jobId, 'state.json'), 'utf-8'));
    } catch {
      continue;
    }
    // createdAtの無いstate.jsonはCLIが作ったジョブではない（テスト等の残骸）。
    if (!raw.createdAt) continue;
    const card = cardByJobId.get(jobId);
    cardByJobId.delete(jobId);
    sessions.push({
      name: raw.name || null, cwd: raw.cwd || null, launchedAt: raw.createdAt,
      ...sessionInfoFor({ jobId }),
      card: card ? { file: card.file, groupId: card.groupId, name: card.linked.name || null } : null,
    });
  }
  for (const { file, groupId, linked } of cardByJobId.values()) {
    sessions.push({
      name: linked.name || null, cwd: null, launchedAt: linked.launchedAt || null,
      ...sessionInfoFor({ jobId: linked.jobId }),
      card: { file, groupId, name: linked.name || null },
    });
  }
  return sessions.sort((a, b) => String(b.launchedAt || '').localeCompare(String(a.launchedAt || '')));
}

async function replyToJob(jobId, text, cwd) {
  const jobState = readJobState(jobId);
  const transcriptPath = resolveTranscriptPath(jobId);
  const sessionId = (jobState && jobState.sessionId) || sessionIdFromTranscriptPath(transcriptPath);
  if (!sessionId) return { status: 404, body: { error: 'transcript not found' } };
  await runClaudeQuietly(['stop', jobId]);
  await sleep(STOP_SETTLE_MS);
  const result = await launchBackground(['--bg', '--resume', sessionId, '--', buildReplyPrompt(jobState, transcriptPath, text)], cwd, null);
  if (!result.jobId) return { status: 500, body: { error: 'launch failed', detail: 'job id not found' } };
  return { status: 200, body: { launched: true, jobId: result.jobId } };
}

function readSkillFrontmatter(text) {
  const lines = text.split(/\r?\n/);
  if (lines[0] !== '---') return {};
  const fields = {};
  for (let i = 1; i < lines.length && lines[i] !== '---'; i++) {
    const m = lines[i].match(/^(name|description):\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if (value === '|' || value === '>' || value === '') {
      const block = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) block.push(lines[++i].trim());
      value = block.join(' ');
    }
    fields[m[1]] = value.replace(/^(['"])(.*)\1$/, '$2');
  }
  return fields;
}

function listSkills() {
  const skills = [];
  for (const dir of fs.existsSync(SKILLS_DIR) ? fs.readdirSync(SKILLS_DIR) : []) {
    if (dir.startsWith('.')) continue;
    const skillPath = path.join(SKILLS_DIR, dir, 'SKILL.md');
    if (!fs.existsSync(skillPath)) continue;
    const { name, description } = readSkillFrontmatter(fs.readFileSync(skillPath, 'utf-8'));
    skills.push({ name: name || dir, description: description || '' });
  }
  if (fs.existsSync(COMMANDS_DIR)) {
    const skillNames = new Set(skills.map((s) => s.name));
    for (const file of fs.readdirSync(COMMANDS_DIR)) {
      if (file.startsWith('.') || !file.endsWith('.md')) continue;
      const { name, description } = readSkillFrontmatter(fs.readFileSync(path.join(COMMANDS_DIR, file), 'utf-8'));
      const commandName = name || file.slice(0, -3);
      if (skillNames.has(commandName)) continue;
      skills.push({ name: commandName, description: description || '' });
    }
  }
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}

function readSkillSessions() {
  return readDataJson(SKILL_SESSIONS_PATH, []);
}

function writeSkillSessions(sessions) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeFileAtomic(SKILL_SESSIONS_PATH, JSON.stringify(sessions));
}

function readChatSessions() {
  const sessions = readDataJson(CHAT_SESSIONS_PATH, []);
  return Array.isArray(sessions) ? sessions : [];
}

function writeChatSessions(sessions) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeFileAtomic(CHAT_SESSIONS_PATH, JSON.stringify(sessions));
}

function readChatSuggestions() {
  const suggestions = readDataJson(CHAT_SUGGESTIONS_PATH, []);
  return Array.isArray(suggestions) ? suggestions : [];
}

function writeChatSuggestions(suggestions) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  writeFileAtomic(CHAT_SUGGESTIONS_PATH, JSON.stringify(suggestions));
}

function readRecentConversation(jobId, message) {
  const transcriptPath = resolveTranscriptPath(jobId);
  if (!transcriptPath) return [];
  return parseTranscriptEntriesCached(transcriptPath)
    .filter((e) => e.kind === 'text' && !e.text.includes(message))
    .slice(-6)
    .map((e) => ({ role: e.role, text: truncate(e.text, 500) }));
}

function readTodoImportSession() {
  return readDataJson(TODO_IMPORT_SESSION_PATH, null);
}

// 5h/7dの使用率はステータスラインのstdinにしか渡されないため、statuslineが書き出したスナップショットを読む。
function readRateLimits() {
  try {
    return JSON.parse(fs.readFileSync(RATE_LIMITS_PATH, 'utf-8'));
  } catch {
    return null;
  }
}

// カードIDは「列名＋見出し」のハッシュなので、見出しを直すと別カードになる。タスクの `#N` が重なる
// 旧カード（いまのボードに無いもの）の記録を新しいIDへ付け替え、セッション・コメント・印を失わないようにする。
function boardGroups(board) {
  return board.columns.flatMap((column) => column.groups.map((group) => ({
    column: column.name,
    id: group.id,
    numbers: group.tasks.map((t) => t.number).filter((n) => Number.isInteger(n)),
  })));
}

function remapRenamedCards(records, groups, index) {
  const onBoard = new Set(groups.map((g) => g.id));
  const result = { ...records };
  let changed = false;
  for (const g of groups) {
    if (result[g.id] || !g.numbers.length) continue;
    const candidates = Object.entries(index).filter(([oldId, info]) => !onBoard.has(oldId) && result[oldId]
      && info.column === g.column && info.numbers.some((n) => g.numbers.includes(n)));
    if (candidates.length !== 1) continue;
    const [oldId] = candidates[0];
    result[g.id] = result[oldId];
    delete result[oldId];
    changed = true;
  }
  return { result, changed };
}

function updateCardIndex(groups, index) {
  const now = new Date().toISOString();
  for (const g of groups) {
    if (g.numbers.length) index[g.id] = { column: g.column, numbers: g.numbers, seenAt: now };
  }
  const entries = Object.entries(index);
  if (entries.length > CARD_INDEX_MAX) {
    entries.sort((a, b) => String(b[1].seenAt).localeCompare(String(a[1].seenAt)));
    return Object.fromEntries(entries.slice(0, CARD_INDEX_MAX));
  }
  return index;
}

// 前日までのファイルに付いていたセッション・コメントを、その日初めてボードを開いたときに一度だけ引き継ぐ。
// 2回目以降は引き継がない（その日に閉じたセッションやコメントを前日の記録で戻さないため）。
function previousRecordFiles(prefix, file) {
  const current = `${prefix}-${file.replace(/\.md$/, '')}.json`;
  if (!fs.existsSync(DATA_DIR)) return [];
  return fs.readdirSync(DATA_DIR)
    .filter((n) => n.startsWith(`${prefix}-todo-`) && n.endsWith('.json') && n < current)
    .sort().reverse().slice(0, CARRY_OVER_LOOKBACK_FILES)
    .map((n) => path.join(DATA_DIR, n));
}

function seedFromPreviousDays(prefix, targetPath, file, groups, index) {
  if (fs.existsSync(targetPath)) return;
  const onBoard = new Set(groups.map((g) => g.id));
  const seeded = {};
  for (const prevPath of previousRecordFiles(prefix, file)) {
    const { result } = remapRenamedCards(readDataJson(prevPath, {}), groups, index);
    for (const [id, record] of Object.entries(result)) {
      if (onBoard.has(id) && !seeded[id]) seeded[id] = record;
    }
  }
  if (Object.keys(seeded).length) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(targetPath, JSON.stringify(seeded));
  }
}

function carryOverCardRecords(board, file) {
  const groups = boardGroups(board);
  let index = readDataJson(CARD_INDEX_PATH, {});
  seedFromPreviousDays('sessions', sessionsFilePath(file), file, groups, index);
  seedFromPreviousDays('comments', commentsFilePath(file), file, groups, index);
  for (const recordPath of [sessionsFilePath(file), commentsFilePath(file), CARD_MARKS_PATH]) {
    if (!fs.existsSync(recordPath)) continue;
    const { result, changed } = remapRenamedCards(readDataJson(recordPath, {}), groups, index);
    if (changed) writeFileAtomic(recordPath, JSON.stringify(result));
  }
  index = updateCardIndex(groups, index);
  if (groups.some((g) => g.numbers.length)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(CARD_INDEX_PATH, JSON.stringify(index));
  }
  return board;
}

function attachCardMarks(board) {
  const marks = readDataJson(CARD_MARKS_PATH, {});
  const ids = new Set(boardGroups(board).map((g) => g.id));
  board.cardMarks = Object.fromEntries(Object.entries(marks).filter(([id]) => ids.has(id)));
  return board;
}

function attachSessions(board, file) {
  const sessionsMap = readSessionsMap(file);
  for (const column of board.columns) {
    for (const group of column.groups) {
      group.session = sessionInfoFor(sessionsMap[group.id]);
    }
  }
  return board;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function stringifyBlockContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((c) => (typeof c === 'string' ? c : c.text || '')).join('\n');
  }
  return '';
}

const transcriptEntriesCache = new Map();

// 稼働中のログは5秒ごとに取得されるため、ファイルが変わっていなければ前回の結果を返して全体の読み直しを避ける。
function parseTranscriptEntriesCached(jsonlPath) {
  const { mtimeMs, size } = fs.statSync(jsonlPath);
  const cached = transcriptEntriesCache.get(jsonlPath);
  if (cached && cached.mtimeMs === mtimeMs && cached.size === size) return cached.entries;
  const entries = parseTranscriptEntries(jsonlPath);
  transcriptEntriesCache.delete(jsonlPath);
  transcriptEntriesCache.set(jsonlPath, { mtimeMs, size, entries });
  if (transcriptEntriesCache.size > 20) transcriptEntriesCache.delete(transcriptEntriesCache.keys().next().value);
  return entries;
}

// jsonlトランスクリプトの各行から、text/tool_use/tool_result のみを会話ログとして抽出する（thinkingは除外）。
function parseTranscriptEntries(jsonlPath, limit = 300) {
  const lines = fs.readFileSync(jsonlPath, 'utf-8').split('\n').filter(Boolean);
  const entries = [];
  const toolNamesById = new Map();
  for (const line of lines) {
    let obj;
    try {
      obj = JSON.parse(line);
    } catch {
      continue;
    }
    if (obj.type !== 'user' && obj.type !== 'assistant') continue;
    const content = obj.message && obj.message.content;
    const role = obj.type;
    const at = obj.timestamp || null;
    const uuid = obj.uuid || null;
    if (typeof content === 'string') {
      if (content.trim()) entries.push({ kind: 'text', role, at, uuid, text: truncate(content, 4000) });
      continue;
    }
    if (!Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type === 'text' && block.text && block.text.trim()) {
        entries.push({ kind: 'text', role, at, uuid, text: truncate(block.text, 4000) });
      } else if (block.type === 'tool_use') {
        // AskUserQuestionは選択肢UIの復元にinput全体が必要なため、通常のtool_useより長く許容する。
        const inputLimit = block.name === 'AskUserQuestion' ? 4000 : 1000;
        if (block.id) toolNamesById.set(block.id, block.name);
        entries.push({
          kind: 'tool_use', role, at, uuid,
          name: block.name,
          input: truncate(JSON.stringify(block.input || {}), inputLimit),
        });
      } else if (block.type === 'tool_result') {
        entries.push({ kind: 'tool_result', role, at, uuid, name: toolNamesById.get(block.tool_use_id) || null, text: truncate(stringifyBlockContent(block.content), 1500) });
      }
    }
  }
  return entries.slice(-limit);
}

// 巻き戻し等で同じファイル内に複数の枝があるため、起点からparentUuidをたどった行だけを取り出す。
function extractAncestorLines(lines, leafUuid) {
  const byUuid = new Map();
  lines.forEach((text, index) => {
    try {
      const obj = JSON.parse(text);
      if (obj.uuid) byUuid.set(obj.uuid, { index, obj });
    } catch {
      // 壊れた行は分岐対象にしない。
    }
  });
  const chain = [];
  const seen = new Set();
  for (let cur = byUuid.get(leafUuid); cur && !seen.has(cur.obj.uuid); cur = byUuid.get(cur.obj.parentUuid)) {
    seen.add(cur.obj.uuid);
    chain.push(cur);
  }
  return chain.sort((a, b) => a.index - b.index).map((entry) => entry.obj);
}

const ARTIFACT_KINDS = {
  '.html': 'html', '.htm': 'html',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.svg': 'image',
  '.md': 'markdown',
};
const ARTIFACT_CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.md': 'text/plain; charset=utf-8',
};
const ARTIFACT_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

function isLockedArtifact(filePath) {
  return path.basename(filePath).startsWith('.env') || /secret|credential/i.test(filePath);
}

// 資料表示は文書とソースコードに限る。鍵・設定（拡張子なし、.pem、.json、.npmrc 等）は配下にあっても返さない。
const DOC_VIEW_EXTENSIONS = new Set([
  '.md', '.markdown', '.txt', '.csv', '.tsv', '.log', '.mmd', '.mermaid', '.puml', '.html', '.css', '.scss',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.rb', '.go', '.rs', '.java', '.kt', '.swift',
  '.sh', '.ps1', '.lua', '.sql',
]);

function isViewableDoc(filePath) {
  return DOC_VIEW_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function listWrittenFiles(transcriptPath) {
  const written = new Set();
  for (const file of listTranscriptWithSubagents(transcriptPath)) {
    for (const text of fs.readFileSync(file, 'utf-8').split('\n')) {
      let obj;
      try {
        obj = JSON.parse(text);
      } catch {
        continue;
      }
      const content = obj && obj.message && obj.message.content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        const filePath = block.type === 'tool_use' && ARTIFACT_WRITE_TOOLS.has(block.name) && block.input && (block.input.file_path || block.input.notebook_path);
        if (typeof filePath === 'string' && path.isAbsolute(filePath)) written.add(path.resolve(filePath));
      }
    }
  }
  return [...written];
}

async function gitOutput(cwd, args) {
  try {
    const { stdout } = await execFileAsync('git', ['-C', cwd, ...args], { timeout: 10000, maxBuffer: 4 * 1024 * 1024 });
    return String(stdout);
  } catch {
    return null;
  }
}

// セッションが書いたファイルについて、作業ツリーの状態（git status）と HEAD からの行数の増減を返す。
// プロジェクト置き場の外や秘匿名のファイルは含めない。
async function summarizeSessionChanges(transcriptPath) {
  const files = listWrittenFiles(transcriptPath).filter((p) => isInsideProjectsRoot(p) && !isLockedArtifact(p));
  const byRepo = new Map();
  const results = [];
  for (const filePath of files) {
    const dir = fs.existsSync(path.dirname(filePath)) ? path.dirname(filePath) : null;
    const top = dir && (await gitOutput(dir, ['rev-parse', '--show-toplevel']));
    if (!top) {
      results.push({ path: filePath, repo: null, status: fs.existsSync(filePath) ? 'untracked' : 'deleted', added: null, deleted: null });
      continue;
    }
    const repo = top.trim();
    if (!byRepo.has(repo)) byRepo.set(repo, []);
    byRepo.get(repo).push(filePath);
  }
  for (const [repo, repoFiles] of byRepo) {
    const rel = repoFiles.map((p) => path.relative(fs.realpathSync(repo), fs.existsSync(p) ? fs.realpathSync(p) : p));
    const statusText = (await gitOutput(repo, ['status', '--porcelain=v1', '--', ...rel])) || '';
    const numstatText = (await gitOutput(repo, ['diff', '--numstat', 'HEAD', '--', ...rel])) || '';
    const statusOf = new Map(statusText.split('\n').filter(Boolean).map((l) => [l.slice(3).trim(), l.slice(0, 2).trim()]));
    const numOf = new Map(numstatText.split('\n').filter(Boolean).map((l) => {
      const [a, d, p] = l.split('\t');
      return [p, { added: a === '-' ? null : Number(a), deleted: d === '-' ? null : Number(d) }];
    }));
    repoFiles.forEach((filePath, i) => {
      const code = statusOf.get(rel[i]);
      const status = code === '??' ? 'untracked' : code ? (code.includes('D') ? 'deleted' : code.includes('A') ? 'added' : 'modified') : 'unchanged';
      let { added = null, deleted = null } = numOf.get(rel[i]) || {};
      if (status === 'untracked' && fs.existsSync(filePath)) {
        const text = fs.readFileSync(filePath);
        added = text.includes(0) ? null : text.toString('utf-8').split('\n').filter((l, idx, arr) => idx < arr.length - 1 || l).length;
        deleted = 0;
      }
      results.push({ path: filePath, repo, status, added, deleted });
    });
  }
  return results;
}

function listSessionArtifacts(transcriptPath) {
  const order = [];
  for (const file of listTranscriptWithSubagents(transcriptPath)) {
    for (const text of fs.readFileSync(file, 'utf-8').split('\n')) {
      let obj;
      try {
        obj = JSON.parse(text);
      } catch {
        continue;
      }
      const content = obj && obj.message && obj.message.content;
      if (!Array.isArray(content)) continue;
      for (const block of content) {
        const filePath = block.type === 'tool_use' && ARTIFACT_WRITE_TOOLS.has(block.name) && block.input && block.input.file_path;
        if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) continue;
        if (!ARTIFACT_KINDS[path.extname(filePath).toLowerCase()]) continue;
        const existingIndex = order.indexOf(filePath);
        if (existingIndex !== -1) order.splice(existingIndex, 1);
        order.push(filePath);
      }
    }
  }
  return order.reverse().map((filePath) => ({
    path: filePath,
    kind: ARTIFACT_KINDS[path.extname(filePath).toLowerCase()],
    locked: isLockedArtifact(filePath),
    exists: fs.existsSync(filePath),
  }));
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(body);
}

const MAX_JSON_BYTES = 1024 * 1024;


class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_JSON_BYTES) body += chunk;
    });
    req.on('end', () => (size > MAX_JSON_BYTES ? reject(new HttpError(413, 'too large')) : resolve(body)));
    req.on('error', reject);
  });
}

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;

// 上限を超えたら読み捨てて null を返す（途中で接続を切るとクライアントが413を受け取れないため最後まで受信する）。
function readBinaryBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sanitizeAttachmentName(name) {
  const base = path.basename(String(name || '').replace(/\\/g, '/'));
  const cleaned = base.replace(/[\x00-\x1f/:*?"<>|]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(-120) || 'file';
}

const ALLOWED_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
const BINARY_UPLOAD_PATHS = new Set(['/api/attachments', '/api/inbox/attachments']);

// ブラウザで開いた別サイトからの送信（CSRF）と、外部ドメインを localhost に向ける DNS リバインディングを弾く。
function rejectForeignRequest(req, res, url) {
  if (!ALLOWED_HOSTS.has(String(req.headers.host || '').toLowerCase())) {
    sendJson(res, 403, { error: 'forbidden host' });
    return true;
  }
  if (req.method === 'GET' || req.method === 'HEAD') return false;
  const origin = req.headers.origin;
  if (origin && !ALLOWED_HOSTS.has(origin.replace(/^https?:\/\//, '').toLowerCase())) {
    sendJson(res, 403, { error: 'forbidden origin' });
    return true;
  }
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!BINARY_UPLOAD_PATHS.has(url.pathname) && type !== 'application/json') {
    sendJson(res, 415, { error: 'content-type must be application/json' });
    return true;
  }
  return false;
}

// ハンドラ内の分割代入はオブジェクト前提なので、JSON.parse の結果が null や配列なら 400 にする。
function parseJsonObject(text) {
  const value = JSON.parse(text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new SyntaxError('not an object');
  return value;
}

async function readJsonBody(req) {
  const text = await readBody(req);
  try {
    return parseJsonObject(text);
  } catch {
    throw new HttpError(400, 'invalid json');
  }
}

const server = http.createServer(async (req, res) => {
  try {
    await handleRequest(req, res);
  } catch (err) {
    console.error(err);
    if (res.headersSent) return res.end();
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    return sendJson(res, 500, { error: 'internal error' });
  }
});

// 経路ごとの処理。キーは「メソッド パス」で、メソッドを問わない経路は `*`。
const ROUTES = {};

ROUTES['GET /api/inbox'] = async (req, res, url) => {
    const memos = readInbox().slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return sendJson(res, 200, { memos });
};

ROUTES['POST /api/inbox'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { id, text } = payload;
    if (typeof text !== 'string' || !text.trim() || (id != null && !(typeof id === 'string' && /^[\w-]+$/.test(id)))) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const memos = readInbox();
    const now = new Date().toISOString();
    let memo = id && memos.find((m) => m.id === id);
    if (memo) {
      memo.text = text;
      memo.updatedAt = now;
    } else {
      memo = { id: id || `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`, text, createdAt: now, updatedAt: now };
      memos.push(memo);
    }
    writeInbox(memos);
    return sendJson(res, 200, { memo });
};

ROUTES['POST /api/inbox/delete'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const memos = readInbox();
    const index = memos.findIndex((m) => m.id === payload.id);
    if (index === -1) return sendJson(res, 404, { error: 'not found' });
    memos.splice(index, 1);
    writeInbox(memos);
    fs.rmSync(path.join(INBOX_ATTACHMENTS_DIR, payload.id), { recursive: true, force: true });
    return sendJson(res, 200, {});
};

ROUTES['POST /api/inbox/attachments'] = async (req, res, url) => {
    const id = url.searchParams.get('id') || '';
    if (!/^[\w-]+$/.test(id)) {
      req.resume();
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const body = await readBinaryBody(req, MAX_ATTACHMENT_BYTES);
    if (body === null) return sendJson(res, 413, { error: 'too large' });
    if (body.length === 0) return sendJson(res, 400, { error: 'empty body' });
    const dir = path.join(INBOX_ATTACHMENTS_DIR, id);
    fs.mkdirSync(dir, { recursive: true });
    const saved = path.join(dir, `${Date.now()}-${sanitizeAttachmentName(url.searchParams.get('name'))}`);
    fs.writeFileSync(saved, body);
    return sendJson(res, 200, { path: saved });
};

ROUTES['POST /api/inbox/move'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { id, column, backlogPath } = payload;
    const title = normalizeTaskText(payload.title);
    if (typeof column !== 'string' || !column || /[\\/]|^\.\.?$/.test(column) || !title) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const memos = readInbox();
    const index = memos.findIndex((m) => m.id === id);
    if (index === -1) return sendJson(res, 404, { error: 'not found' });
    const targetDir = resolveLaunchCwd(column, '');
    if (!targetDir) return sendJson(res, 400, { error: 'no matching project directory', column });
    const targets = listBacklogTargets(targetDir);
    if (!targets.length) return sendJson(res, 400, { error: 'source backlog.md not found', targets });
    const sourcePath = targets.length === 1 && !backlogPath ? targets[0] : backlogPath;
    if (!targets.includes(sourcePath)) return sendJson(res, 400, { error: 'backlogPath required', targets });

    const { memoPath, number } = moveInboxMemo(memos[index], title, sourcePath);
    memos.splice(index, 1);
    writeInbox(memos);
    fs.rmSync(path.join(INBOX_ATTACHMENTS_DIR, id), { recursive: true, force: true });
    return sendJson(res, 200, { backlogPath: sourcePath, memoPath, number });
};

ROUTES['POST /api/attachments'] = async (req, res, url) => {
    const file = url.searchParams.get('file') || '';
    const groupId = url.searchParams.get('groupId') || '';
    if (!isValidTodoFile(file) || !/^[\w-]+$/.test(groupId)) {
      req.resume();
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const body = await readBinaryBody(req, MAX_ATTACHMENT_BYTES);
    if (body === null) return sendJson(res, 413, { error: 'too large' });
    if (body.length === 0) return sendJson(res, 400, { error: 'empty body' });
    const dir = path.join(DATA_DIR, 'attachments', file.replace(/\.md$/, ''), groupId);
    fs.mkdirSync(dir, { recursive: true });
    const saved = path.join(dir, `${Date.now()}-${sanitizeAttachmentName(url.searchParams.get('name'))}`);
    fs.writeFileSync(saved, body);
    return sendJson(res, 200, { path: saved });
};

ROUTES['* /api/files'] = async (req, res, url) => {
    return sendJson(res, 200, listTodoFiles());
};

ROUTES['POST /api/card-marks'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { groupId, status, starred } = payload;
    if (typeof groupId !== 'string' || !/^[\w-]+$/.test(groupId)
      || (status !== undefined && status !== '' && !CARD_STATUSES.has(status))
      || (starred !== undefined && typeof starred !== 'boolean')) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const marks = readDataJson(CARD_MARKS_PATH, {});
    const mark = { ...(marks[groupId] || {}) };
    if (status !== undefined) {
      if (status) mark.status = status;
      else delete mark.status;
    }
    if (starred !== undefined) {
      if (starred) mark.starred = true;
      else delete mark.starred;
    }
    if (mark.status || mark.starred) marks[groupId] = { ...mark, updatedAt: new Date().toISOString() };
    else delete marks[groupId];
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(CARD_MARKS_PATH, JSON.stringify(marks));
    return sendJson(res, 200, { mark: marks[groupId] || null });
};

ROUTES['GET /api/board'] = async (req, res, url) => {
    const file = url.searchParams.get('file') || '';
    if (!isValidTodoFile(file)) {
      return sendJson(res, 400, { error: 'invalid file name' });
    }
    const filePath = path.join(TODO_DIR, file);
    if (!fs.existsSync(filePath)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    let board;
    try {
      board = parseBoard(fs.readFileSync(filePath, 'utf-8'));
    } catch (err) {
      return sendJson(res, 500, { error: 'parse failed', detail: String(err.message || err) });
    }
    board = applySavedOrder(board, file);
    board = applyColumnOrder(board);
    board = applyColumnFavorites(board);
    board = carryOverCardRecords(board, file);
    board = attachCardMarks(board);
    board = attachSessions(board, file);
    board = attachComments(board, file);
    board = attachProjectHints(board);
    board = attachSteps(board);
    const date = file.match(/^todo-(\d{4}-\d{2}-\d{2})\.md$/)[1];
    board.date = date;
    board.mtimeMs = fs.statSync(filePath).mtimeMs;
    board.dataWarnings = dataWarnings.slice();
    board.claudeCli = { version: cliVersion(), tested: TESTED_CLAUDE_CLI_VERSION };
    board.history = buildHistory(date);
    board.globalComments = readGlobalComments(file);
    const columnFilter = url.searchParams.get('column');
    if (columnFilter) {
      board.columns = board.columns.filter((c) => c.name === columnFilter);
    }
    return sendJson(res, 200, board);
};

ROUTES['POST /api/board/sync-column'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, column } = payload;
    if (!isValidTodoFile(file) || typeof column !== 'string' || !column || /[\\/]|\.\./.test(column)) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const filePath = path.join(TODO_DIR, file);
    const columnDir = path.join(PROJECTS_ROOT, column);
    if (!fs.existsSync(filePath) || !fs.existsSync(columnDir)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    const { md, items } = syncColumnSection(fs.readFileSync(filePath, 'utf-8'), column, columnDir);
    writeFileAtomic(filePath, md);
    return sendJson(res, 200, { items });
};

ROUTES['POST /api/column-order'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const order = payload && payload.order;
    if (!Array.isArray(order) || !order.every((name) => typeof name === 'string')) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(COLUMN_ORDER_PATH, JSON.stringify(order));
    return sendJson(res, 200, { order });
};

ROUTES['POST /api/column-favorites'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    if (!payload || typeof payload.name !== 'string' || typeof payload.favorite !== 'boolean') {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const favorites = readColumnFavorites().filter((name) => name !== payload.name);
    if (payload.favorite) favorites.push(payload.name);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(COLUMN_FAVORITES_PATH, JSON.stringify(favorites));
    return sendJson(res, 200, { favorites });
};

ROUTES['GET /api/board/version'] = async (req, res, url) => {
    const file = url.searchParams.get('file') || '';
    if (!isValidTodoFile(file)) {
      return sendJson(res, 400, { error: 'invalid file name' });
    }
    const filePath = path.join(TODO_DIR, file);
    if (!fs.existsSync(filePath)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    return sendJson(res, 200, { mtimeMs: fs.statSync(filePath).mtimeMs });
};

ROUTES['POST /api/order'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, order } = payload;
    if (!isValidTodoFile(file) || typeof order !== 'object') {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const orderPath = orderFilePath(file);
    const existing = readDataJson(orderPath, {});
    writeFileAtomic(orderPath, JSON.stringify({ ...existing, ...order }));
    return sendJson(res, 200, { ok: true });
};

ROUTES['POST /api/comments'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, groupId, text } = payload;
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!isValidTodoFile(file) || typeof groupId !== 'string' || !trimmed) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const commentsMap = readCommentsMap(file);
    const list = commentsMap[groupId] || [];
    list.push({ text: trimmed, at: new Date().toISOString() });
    commentsMap[groupId] = list;
    writeFileAtomic(commentsFilePath(file), JSON.stringify(commentsMap));
    return sendJson(res, 200, { comments: list });
};

ROUTES['POST /api/session/cancel'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, groupId, at, jobId } = payload;
    if (!isValidTodoFile(file) || typeof groupId !== 'string' || typeof at !== 'string' ||
        (jobId !== undefined && typeof jobId !== 'string')) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    let stopped = false;
    if (jobId) {
      // 取り消しの間に返信のコピーやタブを閉じたことで別ジョブへ替わっていたら、意図しないセッションを止めない。
      if (!listCardSessions(readSessionsMap(file)[groupId]).some((s) => s.jobId === jobId)) return sendJson(res, 409, { error: 'session changed' });
      // rm しないのは、取り消した後もログと会話履歴を残して続きから返信できるようにするため。
      await runClaudeQuietly(['stop', jobId]);
      stopped = true;
    }
    const commentsMap = readCommentsMap(file);
    const list = (commentsMap[groupId] || []).filter((c) => c.at !== at);
    if (commentsMap[groupId]) {
      commentsMap[groupId] = list;
      writeFileAtomic(commentsFilePath(file), JSON.stringify(commentsMap));
    }
    return sendJson(res, 200, { comments: list, stopped });
};

ROUTES['POST /api/comments/global'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, text } = payload;
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!isValidTodoFile(file) || !trimmed) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const list = readGlobalComments(file);
    list.push({ text: trimmed, at: new Date().toISOString() });
    writeFileAtomic(globalCommentsFilePath(file), JSON.stringify(list));
    return sendJson(res, 200, { comments: list });
};

ROUTES['POST /api/checkbox'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, taskId } = payload;
    if (!isValidTodoFile(file) || typeof taskId !== 'string') {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const filePath = path.join(TODO_DIR, file);
    if (!fs.existsSync(filePath)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    const toggled = toggleTaskLine(fs.readFileSync(filePath, 'utf-8'), taskId);
    if (!toggled) {
      return sendJson(res, 404, { error: 'task not found' });
    }
    writeFileAtomic(filePath, toggled.md);

    let sourceUpdated = false;
    const sourcePath = extractSourcePath(toggled.rawText);
    if (sourcePath && fs.existsSync(sourcePath)) {
      const srcMd = fs.readFileSync(sourcePath, 'utf-8');
      const srcLineIndex = findSourceLine(srcMd, computeAggCore(toggled.rawText), sourcePath);
      if (srcLineIndex != null) {
        const srcLines = srcMd.split('\n');
        const srcTask = srcLines[srcLineIndex].match(/^(\s*- \[)([ x])(\] )(.+)$/);
        srcLines[srcLineIndex] = `${srcTask[1]}${toggled.done ? 'x' : ' '}${srcTask[3]}${srcTask[4]}`;
        writeFileAtomic(sourcePath, srcLines.join('\n'));
        sourceUpdated = true;
      }
    }
    return sendJson(res, 200, { ok: true, done: toggled.done, sourceUpdated });
};

ROUTES['POST /api/tasks'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, columnName, groupTitle, text } = payload;
    const trimmed = normalizeTaskText(text);
    if (!isValidTodoFile(file) || typeof columnName !== 'string' ||
        typeof groupTitle !== 'string' || !trimmed) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const targetDir = resolveLaunchCwd(columnName, groupTitle);
    if (!targetDir) {
      return sendJson(res, 400, { error: 'no matching project directory', columnName });
    }
    const targets = listBacklogTargets(targetDir);
    if (targets.length !== 1) {
      return sendJson(res, 400, { error: targets.length ? 'multiple backlog.md found' : 'source backlog.md not found', targets });
    }
    const sourcePath = targets[0];

    const srcMd = fs.readFileSync(sourcePath, 'utf-8');
    const maxNum = findMaxTaskNumber(srcMd);
    const number = maxNum > 0 ? maxNum + 1 : null;
    const taskBody = number != null ? `#${number} ${trimmed}` : trimmed;
    const newSrcLine = `- [ ] ${taskBody}`;
    const updatedSrc = (srcMd.endsWith('\n') ? srcMd : `${srcMd}\n`) + `${newSrcLine}\n`;
    writeFileAtomic(sourcePath, updatedSrc);

    let mirroredToAggregate = false;
    const aggPath = path.join(TODO_DIR, file);
    if (fs.existsSync(aggPath)) {
      const aggMd = fs.readFileSync(aggPath, 'utf-8');
      const newAggLine = `${newSrcLine} → ${sourcePath}`;
      const updatedAgg = insertTaskUnderHeading(aggMd, columnName, groupTitle, newAggLine);
      if (updatedAgg != null) {
        writeFileAtomic(aggPath, updatedAgg);
        mirroredToAggregate = true;
      }
    }

    return sendJson(res, 200, { task: { number, text: trimmed }, mirroredToAggregate });
};

ROUTES['GET /api/backlog-targets'] = async (req, res, url) => {
    const targetDir = resolveLaunchCwd(url.searchParams.get('column') || '', '');
    const targets = targetDir ? listBacklogTargets(targetDir) : [];
    const labels = targets.map((t) => path.relative(targetDir, path.resolve(t, '..', '..', '..')) || path.basename(targetDir));
    return sendJson(res, 200, { targets, labels });
};

ROUTES['POST /api/tasks/edit'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, taskId, text, remove } = payload;
    const newText = remove === true ? null : normalizeTaskText(text);
    if (!isValidTodoFile(file) || typeof taskId !== 'string' || newText === '') {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const filePath = path.join(TODO_DIR, file);
    if (!fs.existsSync(filePath)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    const rewritten = rewriteTaskLine(fs.readFileSync(filePath, 'utf-8'), taskId, newText);
    if (!rewritten) {
      return sendJson(res, 404, { error: 'task not found' });
    }
    writeFileAtomic(filePath, rewritten.md);

    let sourceUpdated = false;
    const sourcePath = extractSourcePath(rewritten.rawText);
    if (sourcePath && fs.existsSync(sourcePath)) {
      const updatedSrc = rewriteSourceItem(fs.readFileSync(sourcePath, 'utf-8'), computeAggCore(rewritten.rawText), newText, sourcePath);
      if (updatedSrc != null) {
        writeFileAtomic(sourcePath, updatedSrc);
        sourceUpdated = true;
      }
    }
    return sendJson(res, 200, { ok: true, sourceUpdated });
};

function resolveBacklogTarget(columnName, backlogPath) {
  const targetDir = resolveLaunchCwd(columnName, '');
  if (!targetDir) return { error: 'no matching project directory', columnName };
  const targets = listBacklogTargets(targetDir);
  if (!targets.length) return { error: 'source backlog.md not found', targets };
  const sourcePath = targets.length === 1 && !backlogPath ? targets[0] : backlogPath;
  return targets.includes(sourcePath) ? { sourcePath } : { error: 'backlogPath required', targets };
}

// 当日の todo ファイルの列を backlog.md から作り直す。ファイルが無ければ何もせず false を返す。
function mirrorColumn(file, columnName) {
  const aggPath = path.join(TODO_DIR, file);
  if (!fs.existsSync(aggPath)) return false;
  writeFileAtomic(aggPath, syncColumnSection(fs.readFileSync(aggPath, 'utf-8'), columnName, resolveLaunchCwd(columnName, '')).md);
  return true;
}

ROUTES['POST /api/cards'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, columnName, text, createProject } = payload;
    const trimmed = normalizeTaskText(text);
    if (!isValidTodoFile(file) || typeof columnName !== 'string' || !trimmed) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    let projectDir = null;
    if (createProject) {
      const { subName } = createProject;
      if (!isValidProjectName(columnName) || (subName != null && subName !== '' && !isValidProjectName(subName))) {
        return sendJson(res, 400, { error: 'invalid project name' });
      }
      projectDir = path.join(PROJECTS_ROOT, columnName, subName || '');
    }
    const backlogPath = projectDir ? path.join(projectDir, 'docs', 'tasks', 'backlog.md') : payload.backlogPath;
    const projectExists = () => projectDir && fs.existsSync(backlogPath);
    if (projectExists()) return sendJson(res, 409, { error: 'project already exists', backlogPath });

    let sourcePath = backlogPath;
    if (!projectDir) {
      const target = resolveBacklogTarget(columnName, backlogPath);
      if (target.error) return sendJson(res, 400, target);
      sourcePath = target.sourcePath;
    }

    const splitTasks = normalizeSplitTasks(await splitRequest(text.trim()));

    // 分割を待つ間に他の書き込みが入りうるため、ここから応答までは await を挟まず、ファイルもここで読む。
    if (projectExists()) return sendJson(res, 409, { error: 'project already exists', backlogPath });
    if (projectDir) copySddTemplate(projectDir);
    const aggPath = path.join(TODO_DIR, file);
    const mirroredToAggregate = fs.existsSync(aggPath);

    if (splitTasks) {
      const cards = appendSplitTasks(sourcePath, splitTasks, text.trim(), !!projectDir);
      return sendJson(res, 200, { cards, split: true, mirroredToAggregate: mirrorColumn(file, columnName) });
    }

    const srcMd = fs.readFileSync(sourcePath, 'utf-8');
    const maxNum = findMaxTaskNumber(srcMd);
    // テンプレートの採番ルールは「無ければ1」なので、作ったばかりのプロジェクトは無番号運用とみなさない。
    const number = maxNum > 0 || projectDir ? maxNum + 1 : null;
    const taskBody = number != null ? `#${number} ${trimmed}` : trimmed;
    const newSrcLine = `- [ ] ${taskBody}`;
    // テンプレートの backlog.md は末尾が「## 完了」節なので、作ったばかりのプロジェクトではその前に入れる。
    const doneHeading = projectDir ? srcMd.search(/^## 完了/m) : -1;
    const updatedSrc = doneHeading >= 0
      ? `${srcMd.slice(0, doneHeading)}${newSrcLine}\n\n${srcMd.slice(doneHeading)}`
      : (srcMd.endsWith('\n') ? srcMd : `${srcMd}\n`) + `${newSrcLine}\n`;
    writeFileAtomic(sourcePath, updatedSrc);

    if (mirroredToAggregate) {
      const aggMd = fs.readFileSync(aggPath, 'utf-8');
      writeFileAtomic(aggPath, insertStandaloneTaskAfterColumnHeading(aggMd, columnName, `${newSrcLine} → ${sourcePath}`));
    }

    return sendJson(res, 200, { cards: [{ number, text: trimmed }], split: false, mirroredToAggregate });
};

ROUTES['POST /api/steps'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, taskId, index, text, done } = payload;
    if (!isValidTodoFile(file) || typeof taskId !== 'string' || !Number.isInteger(index) ||
        typeof text !== 'string' || typeof done !== 'boolean') {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const filePath = path.join(TODO_DIR, file);
    if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: 'not found' });
    const task = parseBoard(fs.readFileSync(filePath, 'utf-8')).columns
      .flatMap((c) => c.groups).flatMap((g) => g.tasks).find((t) => t.id === taskId);
    const memoPath = task && findMemoPath(task.text);
    if (!memoPath) return sendJson(res, 404, { error: 'memo not found' });
    const md = fs.readFileSync(memoPath, 'utf-8');
    const step = parseSteps(md)[index];
    if (!step || step.text !== text) return sendJson(res, 409, { error: 'steps changed' });
    const lines = md.split('\n');
    lines[step.line] = `- [${done ? 'x' : ' '}] ${step.text}`;
    const updated = lines.join('\n');
    writeFileAtomic(memoPath, updated);
    return sendJson(res, 200, { steps: parseSteps(updated).map(toPublicStep) });
};

ROUTES['GET /api/sessions'] = async (req, res, url) => {
    const file = url.searchParams.get('file') || '';
    if (!isValidTodoFile(file)) {
      return sendJson(res, 400, { error: 'invalid file name' });
    }
    const sessionsMap = readSessionsMap(file);
    rememberTranscriptPaths(file, sessionsMap);
    const result = {};
    for (const groupId of Object.keys(sessionsMap)) {
      result[groupId] = sessionInfoFor(sessionsMap[groupId]);
    }
    return sendJson(res, 200, result);
};

ROUTES['GET /api/sessions/all'] = async (req, res, url) => {
    return sendJson(res, 200, { sessions: listAllSessions(), defaultCwd: PROJECTS_ROOT });
};

ROUTES['POST /api/sessions/create'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text || !isTrustableCwd(payload.cwd)) return sendJson(res, 400, { error: 'invalid payload' });
    const settings = resolveLaunchSettings(payload);
    if (!isValidLaunchSettings(settings)) return sendJson(res, 400, { error: 'invalid launch settings' });
    const name = (typeof payload.name === 'string' && payload.name.trim()) || text.slice(0, 60);
    let result;
    try {
      result = await launchBackground(['--bg', ...buildLaunchSettingArgs(settings), '-n', name, '--', text], payload.cwd, name);
    } catch (err) {
      return sendLaunchFailure(res, err, payload.cwd);
    }
    if (!result.jobId) return sendJson(res, 500, { error: 'launch failed', detail: 'job id not found' });
    if (payload.chat === true) {
      writeChatSessions([...readChatSessions(), { jobId: result.jobId, cwd: payload.cwd, launchedAt: new Date().toISOString() }]);
    }
    return sendJson(res, 200, { jobId: result.jobId });
};

ROUTES['GET /api/chat'] = async (req, res, url) => {
    const sessions = readChatSessions().map((s) => ({ cwd: s.cwd || null, ...sessionInfoFor({ jobId: s.jobId }), launchedAt: s.launchedAt || null }));
    const suggestions = readChatSuggestions().filter((s) => s.status === 'open').reverse()
      .map(({ id, jobId, title, steps, column }) => ({ id, jobId, title, steps, column }));
    return sendJson(res, 200, { sessions, suggestions, defaultCwd: PROJECTS_ROOT });
};

ROUTES['POST /api/chat/close'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    if (typeof payload.jobId !== 'string' || !/^[0-9a-f-]+$/.test(payload.jobId)) return sendJson(res, 400, { error: 'invalid payload' });
    const sessions = readChatSessions();
    if (!sessions.some((s) => s.jobId === payload.jobId)) return sendJson(res, 404, { error: 'session not found' });
    // rmしないのは、閉じた後もセッション一覧からログを見られるようにするため。
    await runClaudeQuietly(['stop', payload.jobId]);
    writeChatSessions(sessions.filter((s) => s.jobId !== payload.jobId));
    writeChatSuggestions(readChatSuggestions().filter((s) => s.jobId !== payload.jobId));
    return sendJson(res, 200, {});
};

ROUTES['POST /api/chat/suggestions'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { jobId, file } = payload;
    const message = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (typeof jobId !== 'string' || !message || !isValidTodoFile(file)) return sendJson(res, 400, { error: 'invalid payload' });
    const isChatSession = () => readChatSessions().some((s) => s.jobId === jobId);
    if (!isChatSession()) return sendJson(res, 404, { error: 'session not found' });
    const boardPath = path.join(TODO_DIR, file);
    const columns = fs.existsSync(boardPath) ? parseBoard(fs.readFileSync(boardPath, 'utf-8')).columns.map((c) => c.name) : [];
    const knownTitles = () => readChatSuggestions().filter((s) => s.jobId === jobId).map((s) => s.title);
    const extracted = await suggestTasks({ columns, known: knownTitles(), context: readRecentConversation(jobId, message), message });
    // 待つ間にタブが閉じられていたら、消したはずの候補を復活させない。
    if (!Array.isArray(extracted) || !isChatSession()) return sendJson(res, 200, { added: 0 });
    const known = new Set(knownTitles());
    const added = [];
    for (const raw of extracted) {
      const [task] = normalizeSplitTasks([raw]) || [];
      if (!task || known.has(task.title)) continue;
      known.add(task.title);
      added.push({
        id: crypto.randomUUID(), jobId, ...task, column: columns.includes(raw.column) ? raw.column : '', source: message, status: 'open',
      });
    }
    if (added.length) writeChatSuggestions([...readChatSuggestions(), ...added]);
    return sendJson(res, 200, { added: added.length });
};

// 見つからない・処理済みなら応答まで済ませて null を返す。
function findOpenSuggestion(res, id) {
  const suggestion = readChatSuggestions().find((s) => s.id === id);
  if (suggestion && suggestion.status === 'open') return suggestion;
  sendJson(res, suggestion ? 409 : 404, { error: suggestion ? 'already handled' : 'not found' });
  return null;
}

function setSuggestionStatus(id, status) {
  writeChatSuggestions(readChatSuggestions().map((s) => (s.id === id ? { ...s, status } : s)));
}

ROUTES['POST /api/chat/suggestions/accept'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { id, file, title, column, backlogPath } = payload;
    if (!isValidTodoFile(file) || typeof column !== 'string' || !column) return sendJson(res, 400, { error: 'invalid payload' });
    const suggestion = findOpenSuggestion(res, id);
    if (!suggestion) return;
    const tasks = normalizeSplitTasks([{ title, steps: suggestion.steps }]);
    if (!tasks) return sendJson(res, 400, { error: 'invalid payload' });
    const target = resolveBacklogTarget(column, backlogPath);
    if (target.error) return sendJson(res, 400, target);
    const cards = appendSplitTasks(target.sourcePath, tasks, suggestion.source, false);
    setSuggestionStatus(id, 'added');
    return sendJson(res, 200, { cards, mirroredToAggregate: mirrorColumn(file, column) });
};

ROUTES['POST /api/chat/suggestions/dismiss'] = async (req, res, url) => {
    const { id } = await readJsonBody(req);
    if (!findOpenSuggestion(res, id)) return;
    setSuggestionStatus(id, 'dismissed');
    return sendJson(res, 200, {});
};

ROUTES['POST /api/sessions/reply'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (typeof payload.jobId !== 'string' || !/^[0-9a-f-]+$/.test(payload.jobId) || !text) return sendJson(res, 400, { error: 'invalid payload' });
    const jobState = readJobState(payload.jobId);
    if (!jobState) return sendJson(res, 404, { error: 'session not found' });
    // カード側の記録（sessions-*.json）の差し替えはカード詳細の返信が担うため、ここから送ると記録とずれる。
    if (listCardLinkedSessions().some(({ linked }) => linked.jobId === payload.jobId)) {
      return sendJson(res, 409, { error: 'card session' });
    }
    if (isSessionBusy(payload.jobId)) return sendJson(res, 200, { launched: false, reason: 'already-running' });
    const cwd = jobState.cwd || PROJECTS_ROOT;
    let reply;
    try {
      reply = await replyToJob(payload.jobId, text, cwd);
    } catch (err) {
      return sendLaunchFailure(res, err, cwd);
    }
    if (reply.status === 200) {
      writeSkillSessions(readSkillSessions().map((s) => (s.jobId === payload.jobId ? { ...s, jobId: reply.body.jobId } : s)));
      const chatSessions = readChatSessions();
      if (chatSessions.some((s) => s.jobId === payload.jobId)) {
        writeChatSessions(chatSessions.map((s) => (s.jobId === payload.jobId ? { ...s, jobId: reply.body.jobId } : s)));
        writeChatSuggestions(readChatSuggestions().map((s) => (s.jobId === payload.jobId ? { ...s, jobId: reply.body.jobId } : s)));
      }
    }
    return sendJson(res, reply.status, reply.body);
};

ROUTES['POST /api/sessions/stop'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    if (typeof payload.jobId !== 'string' || !/^[0-9a-f-]+$/.test(payload.jobId)) return sendJson(res, 400, { error: 'invalid payload' });
    await runClaudeQuietly(['stop', payload.jobId]);
    if (url.pathname === '/api/sessions/delete') await runClaudeQuietly(['rm', payload.jobId]);
    return sendJson(res, 200, {});
};
ROUTES['POST /api/sessions/delete'] = ROUTES['POST /api/sessions/stop'];

ROUTES['GET /api/rate-limits'] = async (req, res, url) => {
    return sendJson(res, 200, { rateLimits: readRateLimits() });
};

ROUTES['GET /api/session/transcript'] = async (req, res, url) => {
    const jobId = url.searchParams.get('jobId') || '';
    if (!/^[0-9a-f-]+$/.test(jobId)) {
      return sendJson(res, 400, { error: 'invalid job id' });
    }
    const transcriptPath = resolveTranscriptPath(jobId);
    if (!transcriptPath) {
      return sendJson(res, 404, { error: 'transcript not found' });
    }
    return sendJson(res, 200, { entries: parseTranscriptEntriesCached(transcriptPath) });
};

ROUTES['GET /api/costs/monthly'] = async (req, res, url) => {
    return sendJson(res, 200, { months: buildMonthlyCosts() });
};

ROUTES['GET /api/costs/done-cards'] = async (req, res, url) => {
    return sendJson(res, 200, { cards: buildDoneCardCosts() });
};

ROUTES['GET /api/costs/cards'] = async (req, res, url) => {
    const file = url.searchParams.get('file');
    if (!isValidTodoFile(file)) return sendJson(res, 400, { error: 'invalid file' });
    return sendJson(res, 200, { cards: buildCardCosts(file) });
};

ROUTES['GET /api/claude-settings'] = async (req, res, url) => {
    return sendJson(res, 200, { global: readGlobalClaudeSettings(), override: readLaunchSettings() });
};

ROUTES['POST /api/claude-settings'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const model = typeof payload.model === 'string' ? payload.model.trim() : '';
    const effort = typeof payload.effort === 'string' ? payload.effort : '';
    if (!isValidLaunchSettings({ model, effort })) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(LAUNCH_SETTINGS_PATH, JSON.stringify({ model, effort }));
    return sendJson(res, 200, { override: { model, effort } });
};

ROUTES['GET /api/skills'] = async (req, res, url) => {
    return sendJson(res, 200, { skills: listSkills() });
};

ROUTES['GET /api/skills/sessions'] = async (req, res, url) => {
    return sendJson(res, 200, { sessions: readSkillSessions().map((s) => ({ ...s, ...sessionInfoFor(s) })) });
};

ROUTES['POST /api/skills/create'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (!text) return sendJson(res, 400, { error: 'invalid payload' });
    const name = `skill作成 ▸ ${text}`.slice(0, 60);
    let result;
    try {
      result = await launchBackground(['--bg', ...buildLaunchSettingArgs(readLaunchSettings()), '-n', name, '--', `/skill-creator ${text}`], SKILL_CWD, name);
    } catch (err) {
      return sendLaunchFailure(res, err, SKILL_CWD);
    }
    if (!result.jobId) return sendJson(res, 500, { error: 'launch failed', detail: 'job id not found' });
    writeSkillSessions([{ jobId: result.jobId, text, launchedAt: new Date().toISOString() }, ...readSkillSessions()]);
    return sendJson(res, 200, { jobId: result.jobId });
};

ROUTES['POST /api/skills/reply'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const text = typeof payload.text === 'string' ? payload.text.trim() : '';
    if (typeof payload.jobId !== 'string' || !text) return sendJson(res, 400, { error: 'invalid payload' });
    const record = readSkillSessions().find((s) => s.jobId === payload.jobId);
    if (!record) return sendJson(res, 404, { error: 'session not found' });
    if (isSessionBusy(record.jobId)) return sendJson(res, 200, { launched: false, reason: 'already-running' });
    let reply;
    try {
      reply = await replyToJob(record.jobId, text, SKILL_CWD);
    } catch (err) {
      return sendLaunchFailure(res, err, SKILL_CWD);
    }
    if (reply.status !== 200) return sendJson(res, reply.status, reply.body);
    const result = reply.body;
    // CLIが別jobIdのコピーで再開しても、画面からは同じ作成セッションとして追い続けたいので記録を差し替える。
    writeSkillSessions(readSkillSessions().map((s) => (s.jobId === record.jobId ? { ...s, jobId: result.jobId } : s)));
    return sendJson(res, 200, { launched: true, jobId: result.jobId });
};

ROUTES['GET /api/todo-import'] = async (req, res, url) => {
    const record = readTodoImportSession();
    return sendJson(res, 200, { session: record ? { ...record, ...sessionInfoFor(record) } : null });
};

ROUTES['POST /api/todo-import'] = async (req, res, url) => {
    const record = readTodoImportSession();
    const running = record && readJobState(record.jobId);
    if (running && (running.state === 'working' || running.state === 'blocked')) {
      return sendJson(res, 200, { launched: false, reason: 'already-running', jobId: record.jobId });
    }
    let result;
    try {
      result = await launchBackground(['--bg', ...buildLaunchSettingArgs(readLaunchSettings()), '-n', 'todo-import', '--', '/todo-import'], PROJECTS_ROOT, 'todo-import');
    } catch (err) {
      return sendLaunchFailure(res, err, PROJECTS_ROOT);
    }
    if (!result.jobId) return sendJson(res, 500, { error: 'launch failed', detail: 'job id not found' });
    fs.mkdirSync(DATA_DIR, { recursive: true });
    writeFileAtomic(TODO_IMPORT_SESSION_PATH, JSON.stringify({ jobId: result.jobId, launchedAt: new Date().toISOString() }));
    return sendJson(res, 200, { launched: true, jobId: result.jobId });
};

ROUTES['POST /api/workspace/trust'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    if (!isTrustableCwd(payload && payload.cwd)) {
      return sendJson(res, 400, { error: 'invalid cwd' });
    }
    markWorkspaceTrusted(payload.cwd);
    return sendJson(res, 200, { trusted: true });
};

ROUTES['POST /api/session/close'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, groupId, jobId } = payload || {};
    if (!isValidTodoFile(file) || typeof groupId !== 'string' || typeof jobId !== 'string' || !/^[0-9a-f-]+$/.test(jobId)) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    if (!listCardSessions(readSessionsMap(file)[groupId]).some((s) => s.jobId === jobId)) {
      return sendJson(res, 404, { error: 'session not found' });
    }
    // rmしないのは、閉じた後もセッション一覧からログを見られるようにするため。
    await runClaudeQuietly(['stop', jobId]);
    removeCardSession(file, groupId, jobId);
    return sendJson(res, 200, {});
};

ROUTES['POST /api/session/launch'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, groupId, columnName, groupTitle, text, newSession, jobId: targetJobId } = payload;
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!isValidTodoFile(file) || typeof groupId !== 'string' || typeof columnName !== 'string' ||
        typeof groupTitle !== 'string' || !trimmed || (targetJobId !== undefined && typeof targetJobId !== 'string')) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const launchSettings = resolveLaunchSettings(payload);
    if (!isValidLaunchSettings(launchSettings)) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const lockKey = buildLaunchLockKey(file, groupId);
    if (activeLaunchKeys.has(lockKey)) {
      return sendJson(res, 409, { error: 'launch in progress' });
    }
    activeLaunchKeys.add(lockKey);
    try {
      const sessionsMap = readSessionsMap(file);
      // 同じカードの別タスクの指示を前の会話に混ぜないため、newSessionでは既存セッションを見ずに新規起動する。
      const cardSessions = listCardSessions(sessionsMap[groupId]);
      const existing = newSession === true ? null
        : targetJobId ? cardSessions.find((s) => s.jobId === targetJobId) : sessionsMap[groupId];
      if (newSession !== true && targetJobId && !existing) {
        return sendJson(res, 409, { error: 'session changed' });
      }
      if (existing && isSessionBusy(existing.jobId)) {
        return sendJson(res, 200, { launched: false, reason: 'already-running', jobId: existing.jobId });
      }
      const cwd = resolveLaunchCwd(columnName, groupTitle);
      if (!cwd) {
        return sendJson(res, 400, { error: 'no matching project directory', columnName });
      }
      const name = `${columnName} ▸ ${groupTitle}`.slice(0, 60);
      const existingState = existing ? readJobState(existing.jobId) : null;
      // --resumeには短縮jobIdではなくフルセッションUUIDを渡す。短縮IDだと`claude`が曖昧一致とみなし、
      // 非対話実行のはずが対話的なResumeピッカーを開いて固まる（実機で確認済み）。
      let mode = 'new';
      let sessionId = null;
      let transcriptPath = null;
      if (existingState) {
        transcriptPath = existingState.linkScanPath || null;
        sessionId = existingState.sessionId || sessionIdFromTranscriptPath(transcriptPath);
        if (sessionId) mode = 'reply';
      } else if (existing && existing.transcriptPath && fs.existsSync(existing.transcriptPath)) {
        transcriptPath = existing.transcriptPath;
        sessionId = sessionIdFromTranscriptPath(transcriptPath);
        if (sessionId) mode = 'revive';
      }
      const prompt = mode === 'new' ? buildNewSessionPrompt(columnName, groupTitle, trimmed) : buildReplyPrompt(existingState, transcriptPath, trimmed);
      // `-`で始まる返信（箇条書き等）をCLIがオプションと解釈しないよう`--`で区切る（`--`はコピーの原因にならないことを実機で確認）。
      // 登録済みのbgセッションへの--resumeにプロンプト以外の引数があると、CLIはコピー（別jobId）を起動する。
      // 削除済みのセッションには保存済みのオプションが無いため、revive では付けて補う。
      const args = mode === 'reply'
        ? ['--bg', '--resume', sessionId, '--', prompt]
        : mode === 'revive'
          ? ['--bg', ...buildLaunchSettingArgs(launchSettings), '--resume', sessionId, '-n', name, '--', prompt]
          : ['--bg', ...buildLaunchSettingArgs(launchSettings), '-n', name, '--', prompt];
      if (mode === 'reply') {
        await runClaudeQuietly(['stop', existing.jobId]);
        await sleep(STOP_SETTLE_MS);
      }
      let result;
      try {
        result = await launchBackground(args, cwd, name);
        // 実機では note を出さずにコピーになったことがあるため、note ではなく jobId の違いで判定する。
        if (mode === 'reply' && result.jobId && result.jobId !== existing.jobId) {
          console.error(`[launch] resume of ${existing.jobId} started copy ${result.jobId}; retrying once. output: ${result.output}`);
          await runClaudeQuietly(['stop', result.jobId]);
          await runClaudeQuietly(['rm', result.jobId]);
          await sleep(STOP_SETTLE_MS);
          result = await launchBackground(args, cwd, name);
        }
      } catch (err) {
        return sendLaunchFailure(res, err, cwd);
      }
      const { jobId, recovered } = result;
      if (!jobId) {
        return sendJson(res, 500, { error: 'could not parse session id from claude output' });
      }
      updateSessionEntry(file, groupId, { jobId, name, launchedAt: new Date().toISOString() }, { keepPrevious: newSession === true, replaceJobId: existing && existing.jobId });
      const copied = mode === 'reply' && jobId !== existing.jobId;
      if (copied && !transcriptUsedWorktree(transcriptPath)) {
        await runClaudeQuietly(['rm', existing.jobId]);
      }
      return sendJson(res, 200, {
        launched: true, jobId, resumed: mode !== 'new',
        ...(copied ? { copied: true } : {}), ...(recovered ? { recovered: true } : {}),
      });
    } finally {
      activeLaunchKeys.delete(lockKey);
    }
};

ROUTES['GET /api/doc/resolve'] = async (req, res, url) => {
    const ref = url.searchParams.get('ref') || '';
    const base = path.resolve(url.searchParams.get('base') || PROJECTS_ROOT);
    const found = resolveDocRef(ref, base);
    if (!found) return sendJson(res, 404, { error: 'not found' });
    return sendJson(res, 200, found);
};

ROUTES['GET /api/doc/related'] = async (req, res, url) => {
    const requested = path.resolve(url.searchParams.get('path') || '/');
    if (!fs.existsSync(requested)) return sendJson(res, 404, { error: 'not found' });
    if (!isUnderProjectsRoot(requested)) return sendJson(res, 403, { error: 'forbidden' });
    const found = findRelatedDocs(requested);
    if (!found) return sendJson(res, 404, { error: 'not found' });
    return sendJson(res, 200, found);
};

ROUTES['GET /api/doc'] = async (req, res, url) => {
    const requested = path.resolve(url.searchParams.get('path') || '/');
    if (isLockedArtifact(requested) || !isViewableDoc(requested)) {
      return sendJson(res, 403, { error: 'forbidden' });
    }
    if (!fs.existsSync(requested)) {
      return sendJson(res, 404, { error: 'not found' });
    }
    // symlinkで配下外を指していても読めないよう、解決後の実体パスで判定する。
    const realRoot = fs.realpathSync(PROJECTS_ROOT);
    if (!fs.realpathSync(requested).startsWith(realRoot + path.sep)) {
      return sendJson(res, 403, { error: 'forbidden' });
    }
    const content = fs.readFileSync(requested);
    if (content.includes(0)) return sendJson(res, 415, { error: 'binary file' });
    res.writeHead(200, { 'Content-Type': `${isMarkdownPath(requested) ? 'text/markdown' : 'text/plain'}; charset=utf-8` });
    return res.end(content);
};

ROUTES['GET /api/session/artifacts'] = async (req, res, url) => {
    const jobId = url.searchParams.get('jobId') || '';
    if (!/^[0-9a-f-]+$/.test(jobId)) {
      return sendJson(res, 400, { error: 'invalid job id' });
    }
    const transcriptPath = resolveTranscriptPath(jobId);
    if (!transcriptPath) {
      return sendJson(res, 404, { error: 'transcript not found' });
    }
    const artifacts = listSessionArtifacts(transcriptPath);
    if (url.pathname === '/api/session/artifacts') {
      return sendJson(res, 200, { artifacts });
    }
    // 任意ファイルの読み出し口にしないため、このセッションが書いたと記録されたパスだけを配信する。
    const artifact = artifacts.find((a) => a.path === url.searchParams.get('path'));
    if (!artifact || artifact.locked) {
      return sendJson(res, 403, { error: 'forbidden' });
    }
    if (!artifact.exists) {
      return sendJson(res, 404, { error: 'not found' });
    }
    const headers = { 'Content-Type': ARTIFACT_CONTENT_TYPES[path.extname(artifact.path).toLowerCase()] };
    // 資料内のスクリプトがviewerと同一オリジンでAPIを叩けないよう、HTML・SVGはsandboxで隔離する。
    if (artifact.kind === 'html' || artifact.path.toLowerCase().endsWith('.svg')) {
      headers['Content-Security-Policy'] = 'sandbox';
    }
    res.writeHead(200, headers);
    return res.end(fs.readFileSync(artifact.path));
};
ROUTES['GET /api/session/artifact'] = ROUTES['GET /api/session/artifacts'];

ROUTES['GET /api/session/changes'] = async (req, res, url) => {
    const jobId = url.searchParams.get('jobId') || '';
    if (!/^[0-9a-f-]+$/.test(jobId)) {
      return sendJson(res, 400, { error: 'invalid job id' });
    }
    const transcriptPath = resolveTranscriptPath(jobId);
    if (!transcriptPath) {
      return sendJson(res, 404, { error: 'transcript not found' });
    }
    return sendJson(res, 200, { files: await summarizeSessionChanges(transcriptPath) });
};

ROUTES['POST /api/session/branch'] = async (req, res, url) => {
    const payload = await readJsonBody(req);
    const { file, groupId, columnName, groupTitle, uuid, text, jobId: sourceJobId } = payload;
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!isValidTodoFile(file) || typeof groupId !== 'string' || typeof columnName !== 'string' ||
        typeof groupTitle !== 'string' || typeof uuid !== 'string' || !uuid || !trimmed) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const launchSettings = resolveLaunchSettings(payload);
    if (!isValidLaunchSettings(launchSettings)) {
      return sendJson(res, 400, { error: 'invalid payload' });
    }
    const lockKey = buildLaunchLockKey(file, groupId);
    if (activeLaunchKeys.has(lockKey)) {
      return sendJson(res, 409, { error: 'launch in progress' });
    }
    activeLaunchKeys.add(lockKey);
    try {
      const sessionsMap = readSessionsMap(file);
      const current = sessionsMap[groupId];
      // 過去のセッション（history）のログからも分岐できるよう、分岐元はjobIdで選ぶ。省略時は現行のセッション。
      const existing = current && sourceJobId
        ? [current, ...(current.history || [])].find((s) => s.jobId === sourceJobId)
        : current;
      const jobState = existing ? readJobState(existing.jobId) : null;
      const transcriptPath = (jobState && jobState.linkScanPath) || (existing && existing.transcriptPath);
      if (!transcriptPath || !fs.existsSync(transcriptPath)) {
        return sendJson(res, 404, { error: 'transcript not found' });
      }
      const chain = extractAncestorLines(fs.readFileSync(transcriptPath, 'utf-8').split('\n').filter(Boolean), uuid);
      if (!chain.length) {
        return sendJson(res, 404, { error: 'uuid not found' });
      }
      const sessionId = crypto.randomUUID();
      // --resumeは<sessionId>.jsonlを元transcriptと同じプロジェクトディレクトリから探すため、同じ場所に置く。
      const branchedPath = path.join(path.dirname(transcriptPath), `${sessionId}.jsonl`);
      fs.writeFileSync(branchedPath, chain.map((obj) => JSON.stringify({ ...obj, sessionId })).join('\n') + '\n');
      const cwd = chain[chain.length - 1].cwd || resolveLaunchCwd(columnName, groupTitle);
      const name = `${columnName} ▸ ${groupTitle}`.slice(0, 60);
      const prompt = buildNewSessionPrompt(columnName, groupTitle, trimmed);
      let result;
      try {
        result = await launchBackground(['--bg', ...buildLaunchSettingArgs(launchSettings), '--resume', sessionId, '-n', name, '--', prompt], cwd, name);
      } catch (err) {
        return sendLaunchFailure(res, err, cwd);
      }
      const { jobId, recovered } = result;
      if (!jobId) {
        return sendJson(res, 500, { error: 'could not parse session id from claude output' });
      }
      updateSessionEntry(file, groupId, { jobId, name, launchedAt: new Date().toISOString(), branchedFrom: { jobId: existing.jobId, uuid } }, { keepPrevious: true });
      // 元ジョブは入力待ちのまま残さない。rmしないのは、元の会話をセッション一覧から見られるようにするため。
      if (jobState && ['blocked', 'done', 'failed'].includes(jobState.state)) {
        await runClaudeQuietly(['stop', existing.jobId]);
      }
      return sendJson(res, 200, { launched: true, jobId, sessionId, ...(recovered ? { recovered: true } : {}) });
    } finally {
      activeLaunchKeys.delete(lockKey);
    }
};

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  if (rejectForeignRequest(req, res, url)) return;
  const route = ROUTES[`${req.method} ${url.pathname}`] || ROUTES[`* ${url.pathname}`];
  if (route) {
    await route(req, res, url);
    if (!res.headersSent) sendJson(res, 404, { error: 'not found' });
    return;
  }

  const staticPages = { '/': 'index.html', '/index.html': 'index.html', '/costs': 'costs.html', '/costs.html': 'costs.html' };
  const asset = url.pathname.match(/^\/static\/([\w-]+\.(?:js|css))$/);
  if (!staticPages[url.pathname] && !asset) {
    res.writeHead(404);
    return res.end('not found');
  }
  const filePath = asset ? path.join(PUBLIC_DIR, 'static', asset[1]) : path.join(PUBLIC_DIR, staticPages[url.pathname]);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end('not found');
    }
    const ext = path.extname(filePath);
    const type = ext === '.js' ? 'application/javascript' : ext === '.css' ? 'text/css' : 'text/html';
    res.writeHead(200, { 'Content-Type': `${type}; charset=utf-8` });
    res.end(data);
  });
}

if (process.argv[2] === 'sync-column') {
  const [file, column] = process.argv.slice(3);
  if (!isValidTodoFile(file) || typeof column !== 'string' || !column || /[\\/]|\.\./.test(column)) {
    console.error('usage: server.js sync-column todo-YYYY-MM-DD.md <column>');
    process.exit(1);
  }
  const filePath = path.join(TODO_DIR, file);
  const columnDir = path.join(PROJECTS_ROOT, column);
  if (!fs.existsSync(filePath) || !fs.existsSync(columnDir)) {
    console.error(`not found: ${fs.existsSync(filePath) ? columnDir : filePath}`);
    process.exit(1);
  }
  const { md, items } = syncColumnSection(fs.readFileSync(filePath, 'utf-8'), column, columnDir);
  writeFileAtomic(filePath, md);
  process.stdout.write(`${items}\n`);
  process.exit(0);
}


if (process.env.VIEWER_CLI_VERSION_CHECK !== '0') detectCliVersion();

server.listen(PORT, '127.0.0.1', () => {
  console.log(`todo viewer: http://localhost:${PORT}`);
});
