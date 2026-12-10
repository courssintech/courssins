import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';
import { CONFIG } from './config.js';

export const configured = Boolean(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
const REMEMBER = 'courssins-remember';
const LAST_ACTIVITY = 'courssins-last-activity';
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
export const setRemember = (v) => localStorage.setItem(REMEMBER, v ? '1' : '0');
const remember = () => localStorage.getItem(REMEMBER) === '1';
// Sessions stay in this tab unless the user explicitly chooses "Remember me".
const storage = {
  getItem: (k) => remember() ? (localStorage.getItem(k) ?? sessionStorage.getItem(k)) : sessionStorage.getItem(k),
  setItem: (k, v) => { if (remember()) { localStorage.setItem(k, v); sessionStorage.removeItem(k); } else { sessionStorage.setItem(k, v); localStorage.removeItem(k); } },
  removeItem: (k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); },
};

export const supabase = configured
  ? createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage } })
  : null;

if (supabase) {
  let idleTimer;
  let hasSession = false;
  let expiring = false;
  let memoryLastActivity = 0;
  let lastStoredActivity = 0;

  const activityStorage = () => (remember() ? localStorage : sessionStorage);
  const lastActivity = () => {
    try {
      const value = Number(activityStorage().getItem(LAST_ACTIVITY));
      return Math.max(memoryLastActivity, Number.isFinite(value) ? value : 0);
    } catch {
      return memoryLastActivity;
    }
  };
  const recordActivity = (force = false) => {
    const now = Date.now();
    memoryLastActivity = now;
    if (!force && now - lastStoredActivity < 30_000) return;
    try {
      activityStorage().setItem(LAST_ACTIVITY, String(now));
      lastStoredActivity = now;
    }
    catch { /* The in-memory timeout still applies when browser storage is unavailable. */ }
  };
  const clearIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = undefined;
  };
  const retrySignOut = (error) => {
    expiring = false;
    console.warn('[courssins] Idle session sign-out failed:', error?.code || error?.name || 'UnknownError');
    idleTimer = setTimeout(expireSession, 5000);
  };
  const expireSession = async () => {
    if (expiring) return;
    expiring = true;
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) {
        retrySignOut(error);
        return;
      }
    } catch (error) {
      retrySignOut(error);
      return;
    }
    location.replace('login.html?timeout=1');
  };
  const scheduleIdleTimeout = () => {
    clearIdleTimer();
    if (!hasSession) return;
    const remaining = IDLE_TIMEOUT_MS - (Date.now() - lastActivity());
    if (remaining <= 0) void expireSession();
    else idleTimer = setTimeout(scheduleIdleTimeout, remaining);
  };

  ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((eventName) => {
    window.addEventListener(eventName, () => {
      if (!hasSession || expiring) return;
      recordActivity();
      scheduleIdleTimeout();
    }, { passive: true });
  });
  window.addEventListener('storage', (event) => {
    if (hasSession && event.key === LAST_ACTIVITY) scheduleIdleTimeout();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') scheduleIdleTimeout();
  });

  supabase.auth.onAuthStateChange((event, session) => {
    hasSession = Boolean(session);
    if (event === 'SIGNED_OUT' || !hasSession) {
      clearIdleTimer();
      try { activityStorage().removeItem(LAST_ACTIVITY); } catch { /* Ignore unavailable browser storage. */ }
      expiring = false;
      return;
    }
    if (event === 'SIGNED_IN') recordActivity(true);
    else if (!lastActivity()) recordActivity();
    scheduleIdleTimeout();
  });
}

export async function getSession() {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session;
}
let profilePromise = null;
export function getProfile(force = false) {
  if (!supabase) return Promise.resolve(null);
  if (!profilePromise || force) {
    profilePromise = (async () => {
      const s = await getSession();
      if (!s) return null;
      const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle();
      return data ? { ...data, email: data.email || s.user.email } : { id: s.user.id, email: s.user.email, role: 'student', full_name: '' };
    })();
  }
  return profilePromise;
}
export const isStaff = (role) => ['tutor', 'admin', 'super_admin'].includes(role);
export const homeFor = (role) => role === 'event_manager' ? 'event-manager.html' : (isStaff(role) ? 'admin.html' : 'dashboard.html');
// Only allow same-site relative redirects such as "course.html?id=x".
export const safeNext = (n) => (n && /^[a-z0-9][a-z0-9\-_./?=&%]*$/i.test(n) && !n.includes('//') && !n.includes(':') ? n : null);

/** Redirects to login if there is no session, or away if the role is not allowed. Returns the profile. */
export async function requireAuth(roles) {
  if (!supabase) return null;
  const session = await getSession();
  if (!session) { location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search)); return new Promise(() => {}); }
  const p = await getProfile();
  if (!p || p.is_active === false) {
    await supabase.auth.signOut();
    profilePromise = null;
    location.replace('login.html?disabled=1');
    return new Promise(() => {});
  }
  if (roles && !roles.includes(p.role)) { location.replace(homeFor(p.role)); return new Promise(() => {}); }
  return p;
}
export async function signOut() {
  if (supabase) await supabase.auth.signOut();
  profilePromise = null;
  location.href = 'index.html';
}
