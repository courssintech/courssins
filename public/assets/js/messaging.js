import { esc, fmtDate, icon, toast } from './ui.js';

const safeHref = (value) => /^(https?:\/\/|\/(?!\/)|[a-z0-9_.-]+\.html(?:[?#]|$))/i.test(String(value || '')) ? esc(String(value)) : '#';

export async function mountNotificationBell({ supabase, me }) {
  const host = document.getElementById('notificationBell'); if (!host) return () => {};
  let channel;
  const refresh = async () => {
    const wasOpen = Boolean(host.querySelector('.notification-popover')?.open);
    const [{ count }, { data }] = await Promise.all([
      supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('read', false),
      supabase.from('notifications').select('id,title,body,link,read,created_at').eq('user_id', me.id).order('created_at', { ascending: false }).limit(6),
    ]);
    const noticePage = me.role === 'student' ? 'dashboard.html#notifications' : 'admin.html#my-notifications';
    host.innerHTML = `<button class="icon-btn notification-bell-button" type="button" aria-label="Notifications" aria-expanded="false" data-bell-toggle>${icon('bell','',19)}${count ? `<span class="bell-count">${count > 99 ? '99+' : count}</span>` : ''}</button><dialog class="notification-popover" aria-label="Notifications"><header><strong>Notifications</strong><div><a href="${noticePage}">View all</a><button type="button" class="icon-btn notification-close" data-close-notifications aria-label="Close notifications">${icon('x','',17)}</button></div></header>${(data || []).map((notice) => `<a class="bell-notice ${notice.read ? '' : 'unread'}" href="${safeHref(notice.link || noticePage)}" data-notification-id="${notice.id}"><span>${esc(notice.title)}</span><small>${esc(notice.body || '')}</small><time>${fmtDate(notice.created_at,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time></a>`).join('') || '<p class="messenger-empty">You’re all caught up.</p>'}<footer><button type="button" data-mark-notifications>Mark all as read</button></footer></dialog>`;
    const button = host.querySelector('[data-bell-toggle]'), popover = host.querySelector('.notification-popover');
    const placePopover = () => {
      const rect = button.getBoundingClientRect();
      popover.style.top = `${Math.max(12, Math.min(rect.bottom + 10, innerHeight - popover.offsetHeight - 12))}px`;
      popover.style.right = `${Math.max(12, innerWidth - rect.right)}px`;
    };
    button?.addEventListener('click', (event) => {
      if (popover.open) { popover.close(); return; }
      popover.showModal(); placePopover(); event.currentTarget.setAttribute('aria-expanded', 'true');
    });
    popover.addEventListener('close', () => button?.setAttribute('aria-expanded', 'false'));
    popover.addEventListener('click', (event) => { if (event.target === popover) popover.close(); });
    popover.querySelector('[data-close-notifications]')?.addEventListener('click', () => popover.close());
    if (wasOpen) { popover.showModal(); placePopover(); button?.setAttribute('aria-expanded', 'true'); }
    host.querySelector('[data-mark-notifications]')?.addEventListener('click', async () => { await supabase.from('notifications').update({ read: true }).eq('user_id', me.id).eq('read', false); refresh(); });
    host.querySelectorAll('[data-notification-id]').forEach((link) => link.addEventListener('click', async (event) => { event.preventDefault(); await supabase.from('notifications').update({ read: true }).eq('id', link.dataset.notificationId).eq('user_id', me.id); location.assign(link.href); }));
  };
  await refresh();
  channel = supabase.channel(`notification-bell:${me.id}`, { config: { private: true } }).on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${me.id}` }, refresh).subscribe();
  return () => channel && supabase.removeChannel(channel);
}
