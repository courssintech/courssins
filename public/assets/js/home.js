import { getSettings, getCourses, getTutors, getPosts, getTestimonials, getHomepageVideos } from './api.js';
import { courseCard, tutorCard, postCard, esc, icon, empty, arr, videoEmbed } from './ui.js';
import { supabase, configured } from './supabase.js';
import { refresh } from './fx.js';
import { carousel } from './fx.js';

const $ = (id) => document.getElementById(id);
const COMMON_TUTOR_SKILLS = [
  'Web Development',
  'Software Engineering',
  'Mobile App Development',
  'Data Analysis',
  'Artificial Intelligence and Machine Learning',
  'Cybersecurity',
  'Cloud Computing and DevOps',
  'UI/UX Design',
  'Digital Marketing',
  'IT Support and Networking',
  'Software Testing and Quality Assurance',
  'Technical Writing',
];
const S = await getSettings();

const h = S.hero || {};
if (h.label) $('heroLabel').textContent = h.label;
if (h.title) $('heroTitle').textContent = h.title;
if (h.text) $('heroText').textContent = h.text;
if (h.primary_text) $('heroPrimary').firstElementChild.textContent = h.primary_text;
if (h.secondary_text) $('heroSecondary').textContent = h.secondary_text;
const heroImage = document.querySelector('.hero-photo img');
const slides = [...new Set([...(Array.isArray(h.images) ? h.images : []), h.image_url].filter((url) => typeof url === 'string' && url.trim()))];
if (heroImage && slides.length) {
  let slideIndex = 0;
  heroImage.src = slides[0];
  if (slides.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) setInterval(() => {
    slideIndex = (slideIndex + 1) % slides.length;
    heroImage.src = slides[slideIndex];
  }, 6000);
}

const stats = arr(S.stats);
if (stats.length) {
  $('statsGrid').innerHTML = stats.map((s) => `<div class="stat" role="listitem"><div class="stat-num"><span data-count="${Number(s.value) || 0}">0</span><span class="suffix">${esc(s.suffix || '')}</span></div><div class="stat-label">${esc(s.label)}</div></div>`).join('');
  const learners = stats.find((s) => /learner/i.test(s.label));
  if (learners) $('heroProof').textContent = `${learners.value}${learners.suffix || ''} learners reached`;
}
const t = S.talent || {};
if (t.title) $('talentTitle').textContent = t.title;
if (t.text) $('talentText').textContent = t.text;
$('talentCards').innerHTML = arr(t.cards).map((c) => `<div class="feature ${c.highlight ? 'is-highlight' : ''}" data-reveal><div class="f-icon">${icon(c.icon, '', 24)}</div><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p></div>`).join('');

const w = S.why || {};
if (w.title) $('whyTitle').textContent = w.title;
if (w.text) $('whyText').textContent = w.text;
$('whyGrid').innerHTML = arr(w.cards).map((c) => `<article class="why-card ${c.active ? 'is-active' : ''}" data-reveal tabindex="-1"><div class="w-icon">${icon(c.icon, '', 26)}</div><h3>${esc(c.title)}</h3><p>${esc(c.text)}</p><a class="link-arrow" href="${esc(c.href || '#')}">${esc(c.cta || 'Learn more')} ${icon('arrow-right', '', 18)}</a></article>`).join('');
// selected card follows hover/focus: only one lime card at a time
const cards = [...document.querySelectorAll('.why-card')];
cards.forEach((c) => { const on = () => { cards.forEach((x) => x.classList.toggle('is-active', x === c)); }; c.addEventListener('mouseenter', on); c.addEventListener('focusin', on); });
const m = S.membership || {};
if (m.title) $('memberTitle').textContent = m.title;
if (m.text) $('memberText').textContent = m.text;
refresh();

const [courses, tutors, posts, testimonials, homepageVideos] = await Promise.all([getCourses(), getTutors(), getPosts(3), getTestimonials(), getHomepageVideos()]);
const tutorApplicationDialog = $('tutorApplicationDialog');
const tutorApplicationForm = $('tutorApplicationForm');
if (tutorApplicationDialog && tutorApplicationForm) {
  const courseOptions = courses.filter((course) => course.slug && course.title && course.published !== false);
  const courseTitles = new Set(courseOptions.map((course) => course.title.trim().toLowerCase()));
  const tutorSkills = COMMON_TUTOR_SKILLS.filter((skill) => !courseTitles.has(skill.toLowerCase()));
  const renderTutorOptions = (items) => items.map(({ value, label }) => `<label class="tutor-preference-option"><input type="checkbox" name="preferred_courses" value="${esc(value)}"><span>${esc(label)}</span></label>`).join('');
  $('tutorApplicationOptions').innerHTML = `${courseOptions.length ? `<section class="tutor-preference-group"><h3>Courses on our website</h3><div class="tutor-preference-grid">${renderTutorOptions(courseOptions.map((course) => ({ value: `course:${course.slug}`, label: `${course.title}${course.is_active === false ? ' (Coming soon)' : ''}` })))}</div></section>` : ''}<section class="tutor-preference-group"><h3>Other common tech skills</h3><div class="tutor-preference-grid">${renderTutorOptions(tutorSkills.map((skill) => ({ value: `skill:${skill}`, label: skill })))}</div></section>`;
  $('openTutorApplication').addEventListener('click', () => tutorApplicationDialog.showModal());
  $('closeTutorApplication').addEventListener('click', () => tutorApplicationDialog.close());
  tutorApplicationDialog.addEventListener('click', (event) => {
    if (event.target === tutorApplicationDialog) tutorApplicationDialog.close();
  });
  tutorApplicationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = $('tutorApplicationMessage');
    const button = tutorApplicationForm.querySelector('button[type="submit"]');
    const preferredCourses = [...tutorApplicationForm.querySelectorAll('input[name="preferred_courses"]:checked')].map((input) => input.value);
    if (!preferredCourses.length || preferredCourses.length > 12) {
      message.className = 'form-msg err';
      message.textContent = 'Choose between 1 and 12 courses or tech skill areas.';
      return;
    }
    if (!configured || !supabase) {
      message.className = 'form-msg err';
      message.textContent = 'Applications are temporarily unavailable. Please try again later.';
      return;
    }
    button.disabled = true;
    message.className = 'form-msg';
    message.textContent = '';
    try {
      const { error } = await supabase.rpc('submit_tutor_application', {
        p_full_name: $('tutorApplicationName').value.trim(),
        p_email: $('tutorApplicationEmail').value.trim(),
        p_whatsapp: $('tutorApplicationWhatsApp').value.trim(),
        p_preferred_courses: preferredCourses,
        p_qualifications: $('tutorApplicationQualifications').value.trim(),
        p_contact_consent: $('tutorApplicationConsent').checked,
      });
      if (error) {
        console.warn('[courssins] Tutor application failed:', error.code || 'request_failed');
        message.className = 'form-msg err';
        message.textContent = 'We could not submit your application right now. Please try again later.';
        return;
      }
      tutorApplicationForm.reset();
      message.className = 'form-msg ok';
      message.textContent = 'Thank you. Your instructor application has been received and will be reviewed by our team.';
    } catch {
      console.warn('[courssins] Tutor application failed: network_error');
      message.className = 'form-msg err';
      message.textContent = 'We could not submit your application right now. Please try again later.';
    } finally {
      button.disabled = false;
    }
  });
}
const comingSoonCourses = courses.filter((c) => c.is_active === false);
const featuredCourses = courses.filter((c) => c.featured && c.is_active !== false);
const homeCourses = [...comingSoonCourses, ...featuredCourses].slice(0, 6);
$('homeCourses').innerHTML = (homeCourses.length ? homeCourses : courses.slice(0, 6)).map(courseCard).join('') || empty('Courses coming soon', 'New programmes are being added.');
$('homeTutors').innerHTML = tutors.map(tutorCard).join('') || empty('Tutors coming soon', 'Tutor profiles will appear here.');
$('homePosts').innerHTML = posts.map(postCard).join('') || empty('No articles yet', 'Check back soon for new articles.');
const visibleHomepageVideos = arr(homepageVideos).map((item) => ({ ...item, embed: videoEmbed(item.video_url, item.title) })).filter((item) => item.embed);
const homepageVideoSection = document.querySelector('[data-home-section="videos"]');
if (visibleHomepageVideos.length) {
  homepageVideoSection.hidden = false;
  $('homepageVideos').innerHTML = visibleHomepageVideos.map((item) => `<article class="card home-video-card" data-reveal><div class="home-video-media">${item.embed}</div><div class="card-body"><h3 class="card-title">${esc(item.title)}</h3></div></article>`).join('');
}
const testimonialSection = $('homeTestimonials');
if (testimonials.length) {
  testimonialSection.hidden = false;
  $('testimonialGrid').innerHTML = testimonials.map((item) => `<article class="review" data-reveal>${item.image_url ? `<img src="${esc(item.image_url)}" alt="" width="56" height="56" style="width:56px;height:56px;object-fit:cover;border-radius:50%">` : ''}<blockquote style="margin-top:12px">${esc(item.quote)}</blockquote><p class="muted" style="margin-top:12px;font-size:.9rem"><strong>${esc(item.name)}</strong>${item.programme ? ` · ${esc(item.programme)}` : ''}</p></article>`).join('');
}
const defaultSections = ['stats', 'talent', 'why', 'courses', 'tutor-request', 'videos', 'tutors', 'testimonials', 'blog', 'membership'];
const sectionSettings = new Map((Array.isArray(S.home_sections) ? S.home_sections : []).map((section) => [section.key, section]));
const sectionNodes = [...document.querySelectorAll('[data-home-section]')];
sectionNodes.forEach((node) => {
  const setting = sectionSettings.get(node.dataset.homeSection);
  if (setting) node.hidden = setting.visible === false || (node.dataset.homeSection === 'testimonials' && !testimonials.length) || (node.dataset.homeSection === 'videos' && !visibleHomepageVideos.length);
});
sectionNodes.sort((a, b) => {
  const index = (node) => sectionSettings.get(node.dataset.homeSection)?.order ?? Math.max(0, defaultSections.indexOf(node.dataset.homeSection));
  return index(a) - index(b);
});
document.querySelector('.hero')?.after(...sectionNodes);
refresh(); carousel(document.querySelector('[data-carousel]'));
