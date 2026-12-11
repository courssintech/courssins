import { getLibrary } from './api.js';
import { esc, icon, empty, setMeta } from './ui.js';
import { getSession, configured } from './supabase.js';
import { CONFIG } from './config.js';
import { refresh } from './fx.js';

const grid = document.getElementById('libGrid'), filters = document.getElementById('libFilters');
const items = await getLibrary(); const loggedIn = configured ? !!(await getSession()) : true;
const siteUrl = CONFIG.SITE_URL.replace(/\/+$/, '');
const libraryUrl = `${siteUrl}/library`;
const indexableItems = items.filter((item) => item.access === 'public' && item.pricing !== 'paid' && item.id);
setMeta({
  title: 'Digital Tech Learning Library in Nigeria',
  description: 'Browse free technology books, guides and learning resources for web development, design, data analysis and cybersecurity.',
  url: libraryUrl,
  jsonld: {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: 'Courssins Digital Learning Library',
    description: 'Free public learning resources curated by Courssins Technology Institute.',
    url: libraryUrl,
    mainEntity: {
      '@type': 'ItemList',
      itemListElement: indexableItems.slice(0, 100).map((item, index) => ({
        '@type': 'ListItem',
        position: index + 1,
        url: `${siteUrl}/library-item.html?id=${encodeURIComponent(item.id)}`,
        name: item.title,
      })),
    },
  },
});
const ICON = { book: 'book', pdf: 'file', material: 'stack', video: 'video', document: 'file' };
const types = ['All', ...new Set(items.map((i) => i.type))]; let type = 'All';
filters.innerHTML = types.map((t) => `<button class="pill" type="button" data-t="${esc(t)}" aria-pressed="${t === type}" style="text-transform:capitalize">${esc(t)}</button>`).join('') + `<div class="search">${icon('search', '', 18)}<input class="input" id="libSearch" type="search" placeholder="Search resources" aria-label="Search resources"></div>`;
const search = document.getElementById('libSearch');
function render() {
  const q = search.value.trim().toLowerCase();
  const list = items.filter((i) => (type === 'All' || i.type === type) && (!q || `${i.title} ${i.description}`.toLowerCase().includes(q)));
  grid.innerHTML = list.map((i) => {
    const locked = i.access === 'members' && !loggedIn;
    return `<article class="card" data-reveal><div class="card-body" style="padding:22px 14px 14px"><span class="f-icon" style="width:52px;height:52px;border-radius:16px;background:var(--lime);display:grid;place-items:center">${icon(ICON[i.type] || 'file', '', 24)}</span>
      <span class="chip" style="text-transform:capitalize">${esc(i.type)} · ${i.pricing === 'paid' ? esc(`${i.currency || 'NGN'} ${i.price}`) : 'Free'}${i.access === 'members' ? ' · members' : ''}</span><h3 class="card-title">${esc(i.title)}</h3><p class="card-text">${esc(i.description)}</p>
      <div class="card-foot">${locked ? '<a class="btn btn-dark btn-sm" href="login.html?next=library.html">Log in to open</a>' : `<a class="btn btn-dark btn-sm" href="library-item.html?id=${encodeURIComponent(i.id)}">View / preview ${icon('external', '', 16)}</a>`}</div></div></article>`;
  }).join('') || empty('No resources found', 'Try another type or search term.');
  refresh(grid);
}
filters.addEventListener('click', (e) => { const b = e.target.closest('[data-t]'); if (!b) return; type = b.dataset.t; filters.querySelectorAll('.pill').forEach((p) => p.setAttribute('aria-pressed', p === b)); render(); });
search.addEventListener('input', render); render();
