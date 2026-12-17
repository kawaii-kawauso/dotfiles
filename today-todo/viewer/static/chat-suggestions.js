let chatSuggestions = [];
let suggestingCount = 0;

function suggestionsOf(jobId) {
  return chatSuggestions.filter((s) => s.jobId === jobId);
}

// 編集中の題名・列とフォーカスを定期更新で失わないよう、既にある候補の要素は作り直さずに使い回す。
function renderChatSuggestions() {
  const list = document.getElementById('chatSuggestionList');
  const shown = suggestionsOf(chatLogView.jobId);
  const existing = new Map([...list.children].map((item) => [item.dataset.suggestionId, item]));
  const ids = new Set(shown.map((s) => s.id));
  for (const [id, item] of existing) if (!ids.has(id)) item.remove();
  shown.forEach((suggestion, i) => {
    const item = existing.get(suggestion.id) || buildSuggestionItem(suggestion);
    if (list.children[i] !== item) list.insertBefore(item, list.children[i] || null);
  });
  document.getElementById('chatSuggestionEmpty').hidden = shown.length > 0;
  document.getElementById('chatSuggestionStatus').textContent = suggestingCount > 0 ? 'タスクを探しています…' : '';
}

function buildSuggestionField(labelText, control, id) {
  const field = document.createElement('div');
  field.className = 'field';
  const label = document.createElement('label');
  label.className = 'field-label';
  label.textContent = labelText;
  label.htmlFor = id;
  control.id = id;
  field.append(label, control);
  return field;
}

function buildSuggestionItem(suggestion) {
  const item = document.createElement('li');
  item.className = 'chat-suggestion';
  item.dataset.suggestionId = suggestion.id;
  const prefix = `suggestion-${suggestion.id}`;

  const title = document.createElement('textarea');
  title.rows = 2;
  title.value = suggestion.title;
  item.appendChild(buildSuggestionField('タスク', title, `${prefix}-title`));

  const column = document.createElement('select');
  column.append(new Option('列を選んでください', ''), ...boardData.columns.map((c) => new Option(c.name, c.name)));
  column.value = suggestion.column;
  if (column.selectedIndex < 0) column.value = '';
  item.appendChild(buildSuggestionField('追加先の列', column, `${prefix}-column`));

  const backlog = document.createElement('select');
  const backlogField = buildSuggestionField('書き込み先', backlog, `${prefix}-backlog`);
  backlogField.hidden = true;
  item.appendChild(backlogField);
  const refreshTargets = async () => {
    const name = column.value;
    const response = name ? await fetchJson(`/api/backlog-targets?column=${encodeURIComponent(name)}`) : null;
    if (column.value !== name) return;
    const { targets, labels } = response && response.ok ? response.data : { targets: [], labels: [] };
    backlog.replaceChildren(...targets.map((target, i) => new Option(labels[i], target)));
    backlogField.hidden = targets.length < 2;
  };
  column.addEventListener('change', refreshTargets);
  refreshTargets();

  if (suggestion.steps.length) {
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    summary.textContent = `手順 ${suggestion.steps.length}件`;
    const steps = document.createElement('ol');
    steps.append(...suggestion.steps.map((text) => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));
    details.append(summary, steps);
    item.appendChild(details);
  }

  const actions = document.createElement('div');
  actions.className = 'chat-suggestion-actions';
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'btn btn-secondary btn--sm';
  dismiss.textContent = '捨てる';
  const accept = document.createElement('button');
  accept.type = 'button';
  accept.className = 'btn btn-primary btn--sm';
  accept.textContent = '追加';
  const buttons = [dismiss, accept];
  dismiss.addEventListener('click', () => dismissSuggestion(suggestion, buttons));
  accept.addEventListener('click', () => {
    if (!title.value.trim()) showFieldError(title, 'タスクの内容を入力してください');
    if (!column.value) showFieldError(column, '追加先の列を選んでください');
    if (!title.value.trim() || !column.value) {
      (title.value.trim() ? column : title).focus();
      return;
    }
    acceptSuggestion(suggestion, {
      title: title.value.trim(), column: column.value, backlogPath: backlogField.hidden ? undefined : backlog.value,
    }, buttons);
  });
  actions.append(dismiss, accept);
  item.appendChild(actions);
  return item;
}

function removeSuggestion(id) {
  chatSuggestions = chatSuggestions.filter((s) => s.id !== id);
  renderChatSuggestions();
}

async function acceptSuggestion(suggestion, { title, column, backlogPath }, buttons) {
  const file = currentFile;
  for (const b of buttons) b.disabled = true;
  const response = await runOwnBoardWrite(file, () => postJson('/api/chat/suggestions/accept', { id: suggestion.id, file, title, column, backlogPath }));
  for (const b of buttons) b.disabled = false;
  if (!response.ok) {
    showFailureToast(`タスクの追加に失敗しました: ${formatFailureReason(response)}`, () => acceptSuggestion(suggestion, { title, column, backlogPath }, buttons));
    return;
  }
  removeSuggestion(suggestion.id);
  if (response.data.mirroredToAggregate && file === currentFile) await loadBoard(currentFile);
  showToast('カードを追加しました');
}

async function dismissSuggestion(suggestion, buttons) {
  for (const b of buttons) b.disabled = true;
  const response = await postJson('/api/chat/suggestions/dismiss', { id: suggestion.id });
  for (const b of buttons) b.disabled = false;
  if (!response.ok) {
    showFailureToast(`候補を捨てられませんでした: ${formatFailureReason(response)}`, () => dismissSuggestion(suggestion, buttons));
    return;
  }
  removeSuggestion(suggestion.id);
}

// 候補は会話の補助なので、失敗しても通知で会話を遮らない（サーバーのログには残る）。
async function suggestTasksFromMessage(jobId, text) {
  suggestingCount += 1;
  renderChatSuggestions();
  await postJson('/api/chat/suggestions', { jobId, text, file: currentFile });
  suggestingCount -= 1;
  if (document.getElementById('chatDialog').open) await refreshChat();
}
