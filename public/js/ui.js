export function showView(viewId) {
  document.querySelectorAll('.view-section').forEach((el) => {
    el.classList.toggle('active', el.id === viewId);
  });
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const item = document.createElement('div');
  item.className = `toast-item ${type}`;
  item.textContent = message;
  container.appendChild(item);

  setTimeout(() => {
    item.remove();
  }, 2400);
}

export function showConfirmModal({ title = '■ CONFIRM', message, confirmText = '확인', danger = false }) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('modal-overlay');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const cancelBtn = document.getElementById('modal-cancel');
    const confirmBtn = document.getElementById('modal-confirm');

    titleEl.textContent = title;
    bodyEl.textContent = message;
    confirmBtn.textContent = confirmText;
    confirmBtn.className = danger ? 'btn-danger' : 'btn-primary';
    overlay.classList.remove('hidden');

    const cleanup = (result) => {
      overlay.classList.add('hidden');
      cancelBtn.removeEventListener('click', onCancel);
      confirmBtn.removeEventListener('click', onConfirm);
      resolve(result);
    };

    const onCancel = () => cleanup(false);
    const onConfirm = () => cleanup(true);

    cancelBtn.addEventListener('click', onCancel);
    confirmBtn.addEventListener('click', onConfirm);
  });
}

export function showPromptModal({ title = '■ INPUT', label, placeholder = '', maxLength = 4, pattern = null }) {
  return new Promise((resolve) => {
    const overlay = document.getElementById('modal-overlay');
    const titleEl = document.getElementById('modal-title');
    const bodyEl = document.getElementById('modal-body');
    const cancelBtn = document.getElementById('modal-cancel');
    const confirmBtn = document.getElementById('modal-confirm');

    titleEl.textContent = title;
    bodyEl.innerHTML = '';

    const labelEl = document.createElement('label');
    labelEl.className = 'field-label';
    labelEl.textContent = label;

    const inputEl = document.createElement('input');
    inputEl.type = 'text';
    inputEl.className = 'clean-input tabular-nums';
    inputEl.placeholder = placeholder;
    inputEl.maxLength = maxLength;

    bodyEl.appendChild(labelEl);
    bodyEl.appendChild(inputEl);

    confirmBtn.textContent = '변경';
    confirmBtn.className = 'btn-primary';
    overlay.classList.remove('hidden');
    inputEl.focus();

    const cleanup = (value) => {
      overlay.classList.add('hidden');
      cancelBtn.removeEventListener('click', onCancel);
      confirmBtn.removeEventListener('click', onConfirm);
      inputEl.removeEventListener('keydown', onKeyDown);
      resolve(value);
    };

    const onCancel = () => cleanup(null);
    const onConfirm = () => {
      const val = inputEl.value.trim();
      if (pattern && !pattern.test(val)) {
        showToast('형식이 올바르지 않습니다.', 'error');
        return;
      }
      cleanup(val);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        onConfirm();
      }
    };

    cancelBtn.addEventListener('click', onCancel);
    confirmBtn.addEventListener('click', onConfirm);
    inputEl.addEventListener('keydown', onKeyDown);
  });
}
