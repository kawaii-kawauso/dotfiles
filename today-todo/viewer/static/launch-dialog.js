const PROCEED_CAREFULLY = '判断が要るところは確認してから進めてください。';

let launchRequest = null;
let launchDialogFocusReturn = null;

// request: { label, text, cwds, card }。card があればカードに紐づけて、無ければ cwds のどれかでチャットとして起動する。
function openLaunchDialog(request) {
  const dialog = document.getElementById('launchDialog');
  if (dialog.open) return;
  launchRequest = request;
  launchDialogFocusReturn = captureFocusReturn();
  document.getElementById('launchDialogTarget').textContent = request.label;
  const cwds = request.cwds || [];
  document.getElementById('launchCwdSelect').replaceChildren(...cwds.map(({ path, label }) => new Option(label, path)));
  document.getElementById('launchCwdField').hidden = cwds.length < 2;
  const input = document.getElementById('launchText');
  clearFieldError(input);
  input.value = request.text;
  resetLaunchSelects('dialog');
  setLaunchDialogBusy(false);
  dialog.showModal();
  attachToastRegionToTopmostDialog();
  input.focus();
  // 末尾の長い引用ではなく、先頭の指示が見える位置で開く。
  input.setSelectionRange(0, 0);
  input.scrollTop = 0;
}

function setLaunchDialogBusy(busy) {
  const submit = document.getElementById('launchSubmit');
  submit.disabled = busy;
  submit.setAttribute('aria-busy', String(busy));
}

async function openColumnLaunchDialog(columnName) {
  const response = await fetchJson(`/api/backlog-targets?column=${encodeURIComponent(columnName)}`);
  if (!response.ok) {
    showFailureToast(`起動先を調べられませんでした: ${formatFailureReason(response)}`, () => openColumnLaunchDialog(columnName));
    return;
  }
  const { targets, labels } = response.data;
  if (!targets.length) {
    showToast(`${columnName} には backlog.md のあるプロジェクトが無いため起動できません`);
    return;
  }
  const cwds = targets.map((target, i) => ({ path: target.replace(/\/docs\/tasks\/backlog\.md$/, ''), label: labels[i] }));
  openLaunchDialog({ label: columnName, text: '', cwds });
}

function cardLaunchTarget(column, group) {
  return { file: currentFile, columnName: column.name, groupId: group.id, groupTitle: group.title };
}

function openCardLaunchDialog(column, group) {
  openLaunchDialog({
    label: group.title,
    text: `このカードの未完了タスクを進めてください。${PROCEED_CAREFULLY}`,
    card: cardLaunchTarget(column, group),
  });
}

function openTaskLaunchDialog(column, group, task) {
  openLaunchDialog({
    label: group.title,
    text: `次のタスクだけを進めてください。${PROCEED_CAREFULLY}\n\n> ${formatTaskQuote(task)}`,
    card: cardLaunchTarget(column, group),
  });
}

async function submitLaunchDialog() {
  const dialog = document.getElementById('launchDialog');
  if (!launchRequest || document.getElementById('launchSubmit').disabled) return;
  const input = document.getElementById('launchText');
  const text = input.value.trim();
  if (!text) {
    showFieldError(input, '依頼文を入力してください');
    input.focus();
    return;
  }
  const request = launchRequest;
  const settings = readLaunchSelects('dialog');
  if (request.card) {
    dialog.close();
    await sendCardComment(request.card, text, { newSession: true, ...settings });
    return;
  }
  setLaunchDialogBusy(true);
  const cwd = document.getElementById('launchCwdSelect').value;
  const response = await postJson('/api/sessions/create', { cwd, text, chat: true, ...settings });
  // 送信中に閉じて別の対象で開き直していたら、そのダイアログには触らない。
  const isSameRequest = launchRequest === request;
  if (isSameRequest) setLaunchDialogBusy(false);
  if (isUntrustedWorkspace(response)) {
    showUntrustedWorkspaceDialog(response.data.cwd, submitLaunchDialog);
    return;
  }
  if (!response.ok) {
    showFailureToast(`セッションの起動に失敗しました: ${formatFailureReason(response)}`, submitLaunchDialog);
    return;
  }
  if (isSameRequest) dialog.close();
  showToast(`セッションを起動しました（id: ${response.data.jobId}）`);
  suggestTasksFromMessage(response.data.jobId, text);
  await showChatSession(response.data.jobId);
}

function setupLaunchDialog() {
  const dialog = document.getElementById('launchDialog');
  document.getElementById('launchDialogCloseBtn').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => {
    launchRequest = null;
    attachToastRegionToTopmostDialog();
    restoreFocusReturn(launchDialogFocusReturn);
    launchDialogFocusReturn = null;
  });
  bindSubmitShortcut(document.getElementById('launchText'), submitLaunchDialog);
  document.getElementById('launchSubmit').addEventListener('click', submitLaunchDialog);
}
