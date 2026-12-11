import { CONFIG } from './config.js';
import { supabase, configured, getSession, getProfile, homeFor, signOut } from './supabase.js';
import { getSetting, subscribe } from './api.js';
import { toast, socialLinks, esc } from './ui.js';
import { icon } from './icons.js';
import { initFx, refresh } from './fx.js';

const here = (location.pathname.split('/').pop() || 'index.html').replace('.html', '') || 'index';
const INSTALL_DISMISSED_KEY = 'courssins-install-dismissed-at';
const INSTALLED_KEY = 'courssins-installed';

function initInstallExperience() {
  if (!document.querySelector('link[rel="manifest"]')) {
    const manifest = document.createElement('link');
    manifest.rel = 'manifest';
    manifest.href = '/manifest.webmanifest';
    document.head.append(manifest);
  }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname))) {
    navigator.serviceWorker.register('/sw.js').catch((error) => console.warn('[courssins] App install support is unavailable:', error.name));
  }

  let installEvent = null;
  let promptNode = null;
  const isInstalled = () => {
    try { return localStorage.getItem(INSTALLED_KEY) === '1' || window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
    catch { return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; }
  };
  const dismissedRecently = () => {
    try { return Date.now() - Number(localStorage.getItem(INSTALL_DISMISSED_KEY) || 0) < 7 * 24 * 60 * 60 * 1000; }
    catch { return false; }
  };
  const dismiss = () => {
    promptNode?.remove();
    try { localStorage.setItem(INSTALL_DISMISSED_KEY, String(Date.now())); }
    catch { /* The prompt still closes when storage is unavailable. */ }
  };

  const renderPrompt = () => {
    if (promptNode || isInstalled() || dismissedRecently()) return;
    promptNode = document.createElement('aside');
    promptNode.className = 'install-prompt';
    promptNode.setAttribute('aria-labelledby', 'installPromptTitle');
    promptNode.innerHTML = `<div class="install-prompt-mark" aria-hidden="true"><img src="/assets/images/pwa-icon.svg" alt=""></div>
      <div class="install-prompt-copy"><h2 id="installPromptTitle">Take Courssins with you</h2><p>Install the app for quick access to your courses and learning dashboard.</p><p class="install-prompt-hint" hidden></p></div>
      <div class="install-prompt-actions"><button class="btn btn-lime btn-sm" type="button" data-install-action>Install app</button><button class="install-prompt-close" type="button" aria-label="Not now">Not now</button></div>`;
    document.body.append(promptNode);
    promptNode.querySelector('[data-install-action]').addEventListener('click', async () => {
      if (!installEvent) {
        const hint = promptNode.querySelector('.install-prompt-hint');
        const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
        hint.textContent = ios
          ? 'To install, tap Share in Safari, then choose “Add to Home Screen”.'
          : 'Open your browser menu and choose “Install app” or “Add to Home Screen”.';
        hint.hidden = false;
        return;
      }
      const prompt = installEvent;
      installEvent = null;
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === 'accepted') {
        try { localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* The installed app is still detected by display mode. */ }
        promptNode?.remove();
        promptNode = null;
      } else dismiss();
    });
    promptNode.querySelector('.install-prompt-close').addEventListener('click', dismiss);
  };

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    installEvent = event;
  });
  window.addEventListener('appinstalled', () => {
    try { localStorage.setItem(INSTALLED_KEY, '1'); } catch { /* The installed app is still detected by display mode. */ }
    promptNode?.remove();
    promptNode = null;
  });
  if (!isInstalled() && !dismissedRecently()) setTimeout(renderPrompt, 2200);
}

function startActivityHeartbeat() {
  if (!configured) return;
  let sending = false;
  const record = async () => {
    if (sending || document.visibilityState === 'hidden') return;
    sending = true;
    try {
      const { error } = await supabase.rpc('record_my_activity');
      if (error) console.warn('[courssins] Activity status could not be updated:', error.code);
    } catch (error) {
      console.warn('[courssins] Activity status could not be updated:', error?.name || 'UnknownError');
    } finally {
      sending = false;
    }
  };
  void record();
  const interval = setInterval(record, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void record();
  });
  window.addEventListener('pagehide', () => clearInterval(interval), { once: true });
}

async function inject(id, url) {
  const host = document.getElementById(id); if (!host) return null;
  try { host.innerHTML = await (await fetch(url)).text(); } catch { host.innerHTML = ''; }
  return host;
}
function initHeader() {
  const header = document.getElementById('siteHeader'); if (!header) return;
  const onScroll = () => header.classList.toggle('is-stuck', scrollY > 12);
  onScroll(); addEventListener('scroll', onScroll, { passive: true });
  const map = { index: 'index', about: 'about', courses: 'courses', course: 'courses', tutors: 'tutors', tutor: 'tutors', library: 'library', blog: 'blog', article: 'blog' };
  document.querySelectorAll('[data-nav]').forEach((a) => { if (a.dataset.nav === map[here]) { a.classList.add('active'); a.setAttribute('aria-current', 'page'); } });
  const btn = header.querySelector('.menu-toggle'), menu = document.getElementById('mobileMenu');
  const setOpen = (o) => { header.classList.toggle('menu-open', o); btn.setAttribute('aria-expanded', o); btn.setAttribute('aria-label', o ? 'Close menu' : 'Open menu'); menu.toggleAttribute('inert', !o); document.body.classList.toggle('no-scroll', o); };
  setOpen(false);
  btn.addEventListener('click', () => setOpen(!header.classList.contains('menu-open')));
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) setOpen(false); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape') setOpen(false); });
  addEventListener('resize', () => { if (innerWidth > 960) setOpen(false); });
  header.querySelectorAll('[data-signout]').forEach((b) => b.addEventListener('click', signOut));
}
async function initPageBanner() {
  if (['index', 'admin', 'dashboard', 'event-manager', 'learn'].includes(here)) return;
  const main = document.querySelector('main');
  if (!main) return;
  const banner = document.createElement('div');
  banner.className = 'page-banner';
  banner.setAttribute('aria-hidden', 'true');
  main.prepend(banner);
  const hero = await getSetting('hero');
  const sources = [...(Array.isArray(hero?.images) ? hero.images : []), hero?.image_url]
    .filter((source) => typeof source === 'string' && source.trim());
  const slides = [...new Set(sources.map((source) => {
    try {
      const url = new URL(source.trim(), location.href);
      return url.protocol === 'https:' || url.origin === location.origin ? url.href : '';
    } catch {
      return '';
    }
  }).filter(Boolean))].slice(0, 8);
  if (!slides.length) slides.push(new URL('assets/images/hero.svg', location.href).href);
  banner.innerHTML = slides.map((source, index) => `<img${index === 0 ? ' class="is-active" fetchpriority="high"' : ' loading="lazy"'} src="${esc(source)}" alt="" decoding="async">`).join('');
  const images = [...banner.querySelectorAll('img')];
  if (images.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  let activeIndex = 0;
  setInterval(() => {
    images[activeIndex].classList.remove('is-active');
    activeIndex = (activeIndex + 1) % images.length;
    images[activeIndex].classList.add('is-active');
  }, 6000);
}
async function authState() {
  if (!configured) return;
  const s = await getSession(); if (!s) return;
  startActivityHeartbeat();
  const p = await getProfile();
  document.querySelectorAll('[data-auth="out"]').forEach((e) => (e.hidden = true));
  document.querySelectorAll('[data-auth="in"]').forEach((e) => { e.hidden = false; });
  document.querySelectorAll('[data-dash-link]').forEach((a) => { a.href = homeFor(p?.role); });
}
async function initFooter() {
  const site = await getSetting('site'); if (!site) return;
  const c = document.getElementById('footContact'); if (!c) return;
  const rows = [];
  if (site.email) rows.push(`<li>${icon('mail', '', 18)}<a href="mailto:${esc(site.email)}">${esc(site.email)}</a></li>`);
  if (site.phone) rows.push(`<li>${icon('phone', '', 18)}<a href="tel:${esc(site.phone.replace(/\s/g, ''))}">${esc(site.phone)}</a></li>`);
  if (site.address) rows.push(`<li>${icon('pin', '', 18)}<span>${esc(site.address)}</span></li>`);
  c.innerHTML = rows.join('');
  const d = document.getElementById('footDesc'); if (d && site.description) d.textContent = site.description;
  const so = document.getElementById('footSocials'); if (so) so.innerHTML = socialLinks(site.socials);
}
const AD_CATEGORIES = [['courses','Courses and learning'],['events','Events'],['services','Technology services'],['general','Other institute updates']];
const AD_PREF_KEY = 'courssins-ad-preferences-v1';
const cleanAdPreferences = (value) => ({
  allowed_categories: [...new Set(Array.isArray(value?.allowed_categories) ? value.allowed_categories : [])].filter((key) => AD_CATEGORIES.some(([slug]) => slug === key)),
  blocked_ad_ids: [...new Set(Array.isArray(value?.blocked_ad_ids) ? value.blocked_ad_ids : [])].filter((id) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)).slice(0, 200),
});
async function loadAdPreferences() {
  try {
    const session = await getSession();
    if (session) {
      const { data, error } = await supabase.from('advertisement_preferences').select('allowed_categories,blocked_ad_ids').eq('user_id', session.user.id).maybeSingle();
      if (error) return { error };
      if (data) return { session, preferences: cleanAdPreferences(data) };
      let raw;
      try { raw = localStorage.getItem(AD_PREF_KEY); } catch { return { session, preferences: null }; }
      if (!raw) return { session, preferences: null };
      const localPreferences = cleanAdPreferences(JSON.parse(raw));
      const saved = await saveAdPreferences(localPreferences, session);
      if (saved.error) return { error: saved.error };
      try { localStorage.removeItem(AD_PREF_KEY); } catch { /* Account copy has already been saved. */ }
      return { session, preferences: saved.preferences };
    }
    const raw = localStorage.getItem(AD_PREF_KEY);
    return { session: null, preferences: raw ? cleanAdPreferences(JSON.parse(raw)) : null };
  } catch { return { error: new Error('Advertising preferences are unavailable') }; }
}
async function saveAdPreferences(preferences, session) {
  const cleaned = cleanAdPreferences(preferences);
  try {
    if (session) {
      const { error } = await supabase.from('advertisement_preferences').upsert({ user_id: session.user.id, ...cleaned, updated_at: new Date().toISOString() });
      return error ? { error } : { preferences: cleaned };
    }
    localStorage.setItem(AD_PREF_KEY, JSON.stringify(cleaned)); return { preferences: cleaned };
  } catch { return { error: new Error('Advertising preferences could not be saved') }; }
}
function editAdPreferences(current, session) {
  return new Promise((resolve) => {
    const initial = cleanAdPreferences(current || {});
    const overlay = document.createElement('div'); overlay.dataset.adOverlay = '1';
    Object.assign(overlay.style, { position:'fixed', inset:'0', zIndex:'9998', background:'rgba(9,15,22,.76)', display:'grid', placeItems:'center', padding:'18px' });
    overlay.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="adPrefsTitle" style="position:relative;background:var(--paper,#fff);color:var(--ink,#17212b);border-radius:16px;padding:26px;max-width:620px;width:100%;max-height:90vh;overflow:auto"><h2 id="adPrefsTitle">Your advertising choices</h2><p>Courssins campaigns promote courses, events, services, and institute updates. They are contextual and non-personalized. We do not use cross-site browsing or behavioral targeting for these campaigns. Advertising is optional and separate from your account terms.</p><fieldset><legend>Choose the categories you want to see</legend>${AD_CATEGORIES.map(([slug,label]) => `<label class="check" style="display:flex;margin:12px 0"><input type="checkbox" value="${slug}" data-ad-category ${initial.allowed_categories.includes(slug) ? 'checked' : ''}><span>${label}</span></label>`).join('')}</fieldset><p class="hint">You can also hide individual campaigns and change these choices later from Ad preferences.</p><div class="tools"><button class="btn btn-ghost" type="button" data-ad-reject>Reject all ads</button><span class="grow"></span><button class="btn btn-lime" type="button" data-ad-save>Save choices</button></div></section>`;
    document.body.append(overlay);
    let finished = false;
    const finish = async (categories) => {
      if (finished) return; finished = true;
      const result = await saveAdPreferences({ ...initial, allowed_categories: categories }, session);
      if (result.error) { finished = false; toast('We could not save your advertising choices. Ads will stay off until this is resolved.', 'err'); return; }
      overlay.remove(); removeEventListener('keydown', closeOnEscape); resolve(result.preferences);
    };
    const closeOnEscape = (event) => { if (event.key === 'Escape' && overlay.isConnected) finish([]); };
    overlay.querySelector('[data-ad-reject]').addEventListener('click', () => finish([]));
    overlay.querySelector('[data-ad-save]').addEventListener('click', () => finish([...overlay.querySelectorAll('[data-ad-category]:checked')].map((input) => input.value)));
    overlay.addEventListener('click', (event) => { if (event.target === overlay) finish([]); });
    addEventListener('keydown', closeOnEscape);
  });
}
async function openAdPreferences() {
  if (!configured) return toast('Advertising preferences are unavailable until Supabase is connected.', 'err');
  const current = await loadAdPreferences();
  if (current.error) return toast('Advertising preferences are unavailable. Please try again later.', 'err');
  await editAdPreferences(current.preferences, current.session);
}
document.addEventListener('click', (event) => {
  if (!event.target.closest('[data-edit-ad-preferences]')) return;
  const campaign = document.querySelector('[data-ad-overlay]');
  campaign?.querySelector('[data-ad-close]')?.click();
  void openAdPreferences();
});
async function showCampaigns() {
  if (!configured || document.querySelector('[data-ad-overlay]')) return;
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('advertisements').select('id,title,description,category,media_type,media_url,image_url,button_text,target_url').eq('active', true).or(`starts_at.is.null,starts_at.lte.${now}`).or(`ends_at.is.null,ends_at.gt.${now}`).order('created_at', { ascending: false }).limit(20);
  if (error || !data?.length) return;
  let state = await loadAdPreferences();
  if (state.error) return;
  let preferences = state.preferences;
  if (!preferences) preferences = await editAdPreferences(null, state.session);
  if (!preferences?.allowed_categories?.length) return;
  let visible = data.filter((ad) => preferences.allowed_categories.includes(ad.category) && !preferences.blocked_ad_ids.includes(ad.id)).slice(0,5);
  if (!visible.length) return;
  const safeLink = (value) => { try { const u = new URL(value, location.href); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
  const overlay = document.createElement('div'); overlay.dataset.adOverlay = '1';
  Object.assign(overlay.style, { position:'fixed', inset:'0', zIndex:'9998', background:'rgba(9,15,22,.76)', display:'grid', placeItems:'center', padding:'18px' });
  const closeOnEscape = (event) => { if (event.key === 'Escape' && overlay.isConnected) close(); };
  const close = () => { overlay.remove(); removeEventListener('keydown', closeOnEscape); };
  const draw = () => {
    overlay.innerHTML = `<section role="dialog" aria-modal="true" aria-label="Current advertisements" style="position:relative;background:var(--paper,#fff);color:var(--ink,#17212b);border-radius:16px;padding:26px;max-width:1120px;width:100%;max-height:90vh;overflow:auto"><button type="button" data-ad-close aria-label="Close advertisements" style="position:sticky;float:right;top:0;border:0;border-radius:50%;width:42px;height:42px;font-size:25px;cursor:pointer;z-index:2">×</button><h2 style="margin:0 52px 6px 0">Updates from Courssins</h2><p class="hint">Contextual, non-personalized campaigns. <button class="btn btn-ghost btn-sm" type="button" data-edit-ad-preferences>Ad preferences</button></p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px">${visible.map((ad) => { const media = ad.media_url || ad.image_url; const href = safeLink(ad.target_url); const visual = media ? (ad.media_type === 'video' ? `<video src="${esc(media)}" controls muted playsinline style="display:block;width:100%;max-height:260px;object-fit:cover"></video>` : `<img src="${esc(media)}" alt="${esc(ad.title)}" style="display:block;width:100%;max-height:260px;object-fit:cover">`) : ''; return `<article data-ad-card="${esc(ad.id)}" style="border:1px solid var(--line,#ddd);border-radius:12px;overflow:hidden;position:relative"><button type="button" class="btn btn-ghost btn-sm" data-ad-hide="${esc(ad.id)}" style="position:absolute;z-index:1;right:8px;top:8px;background:var(--paper,#fff)">Hide this ad</button>${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" style="color:inherit;text-decoration:none">${visual}<div style="padding:14px"><h3>${esc(ad.title)}</h3><p>${esc(ad.description || '')}</p></div></a>` : `${visual}<div style="padding:14px"><h3>${esc(ad.title)}</h3><p>${esc(ad.description || '')}</p></div>`}</article>`; }).join('')}</div></section>`;
    overlay.querySelector('[data-ad-close]').addEventListener('click', close);
  };
  draw(); document.body.append(overlay);
  overlay.addEventListener('click', async (event) => {
    if (event.target === overlay) return close();
    const hide = event.target.closest('[data-ad-hide]'); if (!hide) return;
    const id = hide.dataset.adHide;
    const result = await saveAdPreferences({ ...preferences, blocked_ad_ids: [...preferences.blocked_ad_ids,id] }, state.session);
    if (result.error) return toast('This ad could not be hidden. Please try again.', 'err');
    preferences = result.preferences; visible = visible.filter((ad) => ad.id !== id);
    if (!visible.length) close(); else draw();
  });
  addEventListener('keydown', closeOnEscape);
}
export function bindNewsletter(root = document) {
  root.querySelectorAll('form[data-newsletter]').forEach((f) => {
    if (f.dataset.bound) return; f.dataset.bound = '1';
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = f.querySelector('input[type=email]'), msg = f.parentElement.querySelector('.form-msg') || f.querySelector('.form-msg'), btn = f.querySelector('button');
      const email = input.value.trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { if (msg) { msg.textContent = 'Enter a valid email address.'; msg.className = 'form-msg err'; } input.focus(); return; }
      btn.disabled = true;
      const r = await subscribe(email);
      btn.disabled = false;
      if (r.offline) { msg.textContent = 'Subscriptions switch on once Supabase is connected (see README).'; msg.className = 'form-msg err'; return; }
      if (!r.ok) { msg.textContent = r.message; msg.className = 'form-msg err'; return; }
      if (!r.existing && r.id) {
        const { data, error } = await supabase.functions.invoke('resend-notifications', { body: { type: 'newsletter', source_id: r.id } });
        if (error || data?.error) { msg.textContent = 'You are subscribed, but we could not notify the team. Please use the contact page if you need a reply.'; msg.className = 'form-msg err'; input.value = ''; return; }
      }
      msg.textContent = r.existing ? 'You are already on the list. Thank you!' : 'You are in. Watch your inbox for updates.'; msg.className = 'form-msg ok'; input.value = ''; toast('Subscribed', 'ok');
    });
  });
}
function pageTransitions() {
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || a.target === '_blank' || a.hasAttribute('download')) return;
    const u = new URL(a.href, location.href); if (u.origin !== location.origin || (u.pathname === location.pathname && u.hash) || u.pathname === location.pathname && u.search === location.search) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    e.preventDefault(); document.body.classList.add('is-leaving'); setTimeout(() => { location.href = a.href; }, 200);
  });
  addEventListener('pageshow', (e) => { if (e.persisted) document.body.classList.remove('is-leaving'); });
}
async function boot() {
  await Promise.all([inject('site-header', 'components/header.html'), inject('site-footer', 'components/footer.html')]);
  initInstallExperience();
  initHeader(); void initPageBanner(); authState(); initFooter(); bindNewsletter(); initFx(); pageTransitions();
  document.querySelectorAll('[data-year]').forEach((e) => (e.textContent = new Date().getFullYear()));
  requestAnimationFrame(() => document.body.classList.add('is-ready'));
  if (['index','about','courses','course','tutors','tutor','library','blog','article'].includes(here)) setTimeout(() => showCampaigns().catch(() => {}), 3500);
  if (!configured) console.info('[courssins] Supabase is not configured yet: showing sample content. Add your keys in assets/js/config.js.');
}
boot();
export { refresh };
