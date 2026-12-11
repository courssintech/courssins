import fs from 'node:fs/promises';

const staticPaths = [
  '/',
  '/about',
  '/courses',
  '/tutors',
  '/library',
  '/blog',
  '/contact',
  '/certificate-verify',
  '/pages',
  '/page.html?slug=terms-and-conditions',
  '/page.html?slug=privacy-policy',
];

const escapeXml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;');

async function fetchRows({ supabaseUrl, anonKey, table, filters, select }) {
  const rows = [];
  const pageSize = 1000;

  for (let offset = 0; ; offset += pageSize) {
    const url = new URL(`/rest/v1/${table}`, supabaseUrl);
    url.search = new URLSearchParams({ select, ...filters }).toString();
    const response = await fetch(url, {
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    });

    if (!response.ok) throw new Error(`Public ${table} query returned HTTP ${response.status}`);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error(`Public ${table} query returned invalid data`);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export async function updateSitemap({ siteUrl, supabaseUrl, anonKey, sitemapPath }) {
  if (!siteUrl || !supabaseUrl || !anonKey) throw new Error('Public site configuration is incomplete');
  const origin = new URL(siteUrl).origin;
  const common = { supabaseUrl, anonKey };
  const [courses, tutors, posts, library, pages] = await Promise.all([
    fetchRows({ ...common, table: 'courses', select: 'slug', filters: { published: 'eq.true', is_active: 'eq.true', order: 'sort_order.asc' } }),
    fetchRows({ ...common, table: 'tutors', select: 'slug', filters: { published: 'eq.true', order: 'sort_order.asc' } }),
    fetchRows({ ...common, table: 'blog_posts', select: 'slug', filters: { published: 'eq.true', published_at: `lte.${new Date().toISOString()}`, order: 'published_at.desc' } }),
    fetchRows({ ...common, table: 'library', select: 'id', filters: { published: 'eq.true', access: 'eq.public', pricing: 'eq.free', order: 'created_at.desc' } }),
    fetchRows({ ...common, table: 'pages', select: 'slug', filters: { published: 'eq.true', order: 'updated_at.desc' } }),
  ]);

  const dynamicPaths = [
    ...courses.map(({ slug }) => `/course.html?id=${encodeURIComponent(slug)}`),
    ...tutors.map(({ slug }) => `/tutor.html?id=${encodeURIComponent(slug)}`),
    ...posts.map(({ slug }) => `/article.html?id=${encodeURIComponent(slug)}`),
    ...library.map(({ id }) => `/library-item.html?id=${encodeURIComponent(id)}`),
    ...pages.map(({ slug }) => `/page.html?slug=${encodeURIComponent(slug)}`),
  ];
  const urls = [...new Set([...staticPaths, ...dynamicPaths])].map((pathname) => `${origin}${pathname}`);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${escapeXml(url)}</loc></url>`).join('\n')}\n</urlset>\n`;
  await fs.writeFile(sitemapPath, xml, 'utf8');
  return urls.length;
}
