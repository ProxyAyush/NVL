import {startLanguage} from './i18n.js';
import {loadSurvey} from './seed.js';
import {setSharedAccess} from './shared.js';

startLanguage();

const form = document.getElementById('pages-pin-form');
const pin = document.getElementById('pages-pin');
const status = document.getElementById('pages-status');
const submit = form.querySelector('button');
const gate = document.getElementById('pages-gate');
const unlockUrl = 'https://narayanpur-gaon-lands.akaakayeye.chatgpt.site/api/pages/unlock';

form.addEventListener('submit',async event=>{
  event.preventDefault();
  if (!/^\d{6}$/.test(pin.value)) return;
  submit.disabled = true;
  form.setAttribute('aria-busy','true');
  status.textContent = 'Opening map…';
  try {
    const response = await fetch(unlockUrl,{
      method:'POST',credentials:'omit',redirect:'error',cache:'no-store',body:new URLSearchParams({pin:pin.value})
    });
    const payload = await response.json();
    if (!response.ok) {
      status.textContent = payload.error ?? 'Map access is temporarily unavailable.';
      return;
    }
    if (!Array.isArray(payload.rows) || typeof payload.scan !== 'string' || !payload.scan.startsWith('data:image/webp;base64,')) {
      throw new Error('Invalid map response');
    }
    loadSurvey(payload.rows,payload.scan,payload.hill);
    setSharedAccess(new URL(unlockUrl).origin,payload.access);
    gate.hidden = true;
    document.body.classList.remove('pages-locked');
    await import('./app.js');
    document.querySelector('.lock-form').addEventListener('submit',event=>{
      event.preventDefault();
      location.reload();
    });
  } catch {
    gate.hidden = false;
    document.body.classList.add('pages-locked');
    status.textContent = 'The map service is temporarily unavailable.';
  } finally {
    pin.value = '';
    submit.disabled = false;
    form.removeAttribute('aria-busy');
    if (!gate.hidden) pin.focus();
  }
});
submit.disabled = false;
