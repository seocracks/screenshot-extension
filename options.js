document.addEventListener('DOMContentLoaded', async () => {
  const input = document.getElementById('imgbb');
  const status = document.getElementById('status');
  const btn = document.getElementById('save');

  const stored = await chrome.storage.sync.get(['imgbbApiKey']);
  if (stored?.imgbbApiKey) input.value = stored.imgbbApiKey;

  btn.addEventListener('click', async () => {
    await chrome.storage.sync.set({ imgbbApiKey: input.value.trim() });
    status.textContent = 'Guardado';
    setTimeout(() => (status.textContent = ''), 1500);
  });
});


