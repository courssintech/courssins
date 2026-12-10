import { supabase, configured, requireAuth, signOut, getProfile } from './supabase.js';
import { getSetting } from './api.js';
import { esc, safeLink, money, fmtDate, icon, modal, toast, setBusy, empty, arr } from './ui.js';
import { CONFIG } from './config.js';
import { mountNotificationBell } from './messaging.js';
import { requestGroqAi } from './ai.js';

const $ = (id) => document.getElementById(id);
const TABS = [['overview', 'Overview', 'home'], ['courses', 'My courses', 'book'], ['lessons', 'Lessons', 'play'], ['assignments', 'Assignments', 'file'], ['grade-history', 'Grade history', 'chart'], ['career', 'Projects and CV', 'award'], ['certificates', 'Certificates', 'award'], ['community', 'Community groups', 'users'], ['ai', 'AI learning assistant', 'sparkle'], ['library', 'Library', 'stack'], ['events', 'Events', 'calendar'], ['tickets', 'My event tickets', 'calendar'], ['payments', 'Payment history', 'card'], ['notifications', 'Notifications', 'bell'], ['settings', 'Account settings', 'settings']];
$('sideNav').innerHTML = TABS.map(([k, l, i]) => `<button class="side-link" type="button" data-tab="${k}" aria-label="${l}" title="${l}">${icon(i, '', 18)}<span class="side-link-label">${l}</span><span class="badge" data-badge="${k}" hidden style="margin-left:auto"></span></button>`).join('');
$('signOutBtn').addEventListener('click', signOut);
const side = $('sidebar'), scrim = $('scrim');
const appShell = document.querySelector('.app');
const menuButton = $('menuBtn');
const toggleSide = (open) => {
  side.classList.toggle('open', open);
  scrim.classList.toggle('open', open);
  if (matchMedia('(max-width: 960px)').matches) menuButton.setAttribute('aria-expanded', String(open));
};
menuButton.addEventListener('click', () => {
  if (matchMedia('(max-width: 960px)').matches) {
    toggleSide(!side.classList.contains('open'));
    return;
  }
  const collapsed = appShell.classList.toggle('sidebar-collapsed');
  menuButton.setAttribute('aria-expanded', String(!collapsed));
  menuButton.setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
});
scrim.addEventListener('click', () => toggleSide(false));
if (matchMedia('(max-width: 960px)').matches) menuButton.setAttribute('aria-expanded', 'false');

const bar = (p) => `<div class="bar lime"><i style="width:${p}%"></i></div>`;
const busyPanel = () => { $('panel').innerHTML = '<div class="card skeleton" style="min-height:280px"></div>'; };

if (!configured) {
  $('panel').innerHTML = `<div class="panel"><h2>Connect Supabase to use the dashboard</h2><p class="muted">Add your project URL and anon key in <code>assets/js/config.js</code>, then reload. See the README for the 5-minute setup.</p><a class="btn btn-lime" style="margin-top:16px" href="index.html">Back to website</a></div>`;
} else {
  const me = await requireAuth();
  $('whoami').textContent = me.full_name || 'My account';
  $('profileLink').title = me.full_name || 'Account settings';
  $('profileAvatar').innerHTML = /^https:\/\//i.test(me.avatar_url || '')
    ? `<img src="${esc(me.avatar_url)}" alt="">`
    : icon('user', '', 18);
  const liveStatus = document.createElement('span'); liveStatus.className = 'dashboard-live is-connecting'; liveStatus.setAttribute('role', 'status'); liveStatus.innerHTML = '<i></i><span>Connecting</span><time></time>'; $('whoami').insertAdjacentElement('afterend', liveStatus);
  const setLiveStatus = (state, label) => { liveStatus.className = `dashboard-live ${state}`; liveStatus.querySelector('span').textContent = label; };
  const updateLiveClock = () => { liveStatus.querySelector('time').textContent = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date()); };
  updateLiveClock(); setInterval(updateLiveClock, 30000);
  const cfg = (await getSetting('certificate')) || {};
  const S = { enrolls: null, prog: {}, lessons: {}, done: null, certCourses: [], certs: null };
  let notificationFilter = 'all';
  const aiConversation = [];
  document.body.insertAdjacentHTML('beforeend', `<button class="ai-fab" id="studentAiLauncher" type="button" data-open-ai aria-label="Ask AI" aria-expanded="false" aria-controls="studentAiDock"><span class="ai-fab-icon" aria-hidden="true">${icon('sparkle', '', 23)}</span><span class="ai-fab-label">Ask AI</span></button>
    <section class="ai-chat-dock" id="studentAiDock" role="dialog" aria-modal="false" aria-labelledby="studentAiDockTitle" aria-describedby="studentAiDockDescription" hidden>
      <header class="ai-chat-dock-head"><div class="ai-chat-dock-brand"><span class="ai-chat-dock-mark" aria-hidden="true">${icon('sparkle', '', 18)}</span><div><h2 id="studentAiDockTitle">Courssins AI</h2><p id="studentAiDockDescription">Learning support, whenever you need it</p></div></div><button class="ai-chat-close" id="studentAiDockClose" type="button" aria-label="Close AI chat">×</button></header>
      <p class="ai-chat-dock-notice">AI can make mistakes. Use it to learn concepts; tutors remain the source for course decisions and grades.</p>
      <div class="ai-transcript ai-chat-dock-transcript" id="studentAiDockTranscript" aria-live="polite"></div>
      <form id="studentAiDockForm" class="ai-compose ai-chat-dock-compose"><label class="sr-only" for="studentAiDockInput">Ask the learning assistant</label><textarea class="input" id="studentAiDockInput" maxlength="6000" rows="2" placeholder="Ask a learning question…" required></textarea><button class="btn btn-lime" type="submit">${icon('arrow-right', '', 16)} Ask</button></form>
      <p class="ai-chat-dock-foot">8 requests per account each day</p>
    </section>`);
  const aiLauncher = $('studentAiLauncher');
  const aiDock = $('studentAiDock');
  const renderAiTranscript = () => {
    const transcript = aiConversation.map((turn) => `<article class="ai-turn ${turn.role}"><strong>${turn.role === 'user' ? 'You' : 'Courssins AI'}</strong><p>${esc(turn.text)}</p></article>`).join('');
    const content = transcript || '<div class="ai-empty"><strong>What are you learning today?</strong><p>Ask for an explanation, an example, programming help, or a hint to get unstuck.</p></div>';
    $('studentAiDockTranscript').innerHTML = content;
    if ($('aiTranscript')) $('aiTranscript').innerHTML = content;
    $('studentAiDockTranscript').scrollTo({ top: $('studentAiDockTranscript').scrollHeight, behavior: 'smooth' });
    $('aiTranscript')?.scrollTo({ top: $('aiTranscript').scrollHeight, behavior: 'smooth' });
  };
  const setAiDockOpen = (open) => {
    aiDock.hidden = !open;
    aiLauncher.setAttribute('aria-expanded', String(open));
    if (open) {
      renderAiTranscript();
      requestAnimationFrame(() => $('studentAiDockInput').focus());
    } else {
      aiLauncher.focus();
    }
  };
  renderAiTranscript();
  $('studentAiDockClose').addEventListener('click', () => setAiDockOpen(false));
  addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !aiDock.hidden) setAiDockOpen(false);
  });
  const loadEnrolls = async () => {
    if (S.enrolls) return S.enrolls;
    const [{ data }, { data: certificates }] = await Promise.all([supabase.from('enrollments').select('*, course:courses(id,slug,title,image_url,duration,price,currency,category,lessons_start_at)').eq('user_id', me.id).order('enrolled_at', { ascending: false }), supabase.from('certificates').select('*').eq('user_id', me.id)]);
    S.enrolls = data || [];
    S.certs = certificates || [];
    S.certCourses = (certificates || []).map((c) => c.course_id);
    await Promise.all(S.enrolls.filter((e) => e.status === 'active' || S.certCourses.includes(e.course_id)).map(async (e) => { const { data: p } = await supabase.rpc('course_progress_summary', { p_course: e.course_id }); S.prog[e.course_id] = p; }));
    return S.enrolls;
  };
  const active = async () => (await loadEnrolls()).filter((e) => e.status === 'active' || S.certCourses.includes(e.course_id));
  const refreshAll = () => { S.enrolls = null; S.certs = null; S.done = null; };
  const ring = (p) => `<div class="ring-progress" style="--p:${p}"><b>${p}%</b></div>`;
  const cpStats = (p) => p ? `<div class="cp-stats"><span>Sections ${p.lessons_done}/${p.lessons_total}</span><span>Assignments ${p.assignments_done}/${p.assignments_total}</span><span>Projects checked ${p.projects_checked || 0}/${p.projects_total || 0}</span><span>${p.eligible ? '<strong style="color:var(--ok)">Eligible for certificate</strong>' : 'Course in progress'}</span></div>` : '';
  const needCourse = (t) => empty('No active courses yet', t || 'Enrol in a course and complete payment to unlock this section.', '<a class="btn btn-lime" href="courses.html">Browse courses</a>');
  const V = {
    async overview() {
      const en = await loadEnrolls(); const act = en.filter((e) => e.status === 'active' || S.certCourses.includes(e.course_id));
      const activeCourseIds = act.map((enrollment) => enrollment.course_id);
      const [{ count: certs }, { count: unread }, { data: quizGrades, error: quizError }, { data: assignmentGrades, error: assignmentError }, { data: latestLesson, error: lessonActivityError }, { data: upcomingAssignments, error: upcomingAssignmentsError }, { data: upcomingEvents, error: upcomingEventsError }, { data: mySubmissions }] = await Promise.all([
        supabase.from('certificates').select('id', { count: 'exact', head: true }).eq('user_id', me.id),
        supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('read', false),
        supabase.from('exam_results').select('exam_id,score,taken_at,exam:exams(is_final)').eq('user_id', me.id).order('taken_at', { ascending: false }),
        supabase.from('assignment_submissions').select('score,assignment:assignments(max_score)').eq('user_id', me.id).eq('status', 'graded').not('score', 'is', null),
        supabase.from('course_progress').select('completed_at').eq('user_id', me.id).order('completed_at', { ascending: false }).limit(1),
        activeCourseIds.length ? supabase.from('assignments').select('id,title,course_id,due_at').in('course_id', activeCourseIds).eq('is_published', true).not('due_at', 'is', null).gte('due_at', new Date().toISOString()).order('due_at').limit(8) : Promise.resolve({ data: [], error: null }),
        supabase.from('events').select('id,title,starts_at,location').eq('published', true).gte('starts_at', new Date().toISOString()).order('starts_at').limit(4),
        supabase.from('assignment_submissions').select('assignment_id').eq('user_id', me.id),
      ]);
      const avg = act.length ? Math.round(act.reduce((n, e) => n + (S.prog[e.course_id]?.percent || 0), 0) / act.length) : 0;
      const quizBest = new Map(), finalBest = new Map();
      for (const row of quizGrades || []) {
        const score = Number(row.score);
        if (!row.exam_id || !Number.isFinite(score)) continue;
        const target = row.exam?.is_final ? finalBest : quizBest;
        target.set(row.exam_id, Math.max(target.get(row.exam_id) ?? -Infinity, score));
      }
      const quizAverage = !quizError && quizBest.size ? Math.round([...quizBest.values()].reduce((sum, score) => sum + score, 0) / quizBest.size) : null;
      const finalAverage = !quizError && finalBest.size ? Math.round([...finalBest.values()].reduce((sum, score) => sum + score, 0) / finalBest.size) : null;
      const assignmentPercents = (assignmentGrades || []).filter((row) => Number.isFinite(Number(row.score)) && Number(row.assignment?.max_score) > 0).map((row) => Number(row.score) / Number(row.assignment.max_score) * 100);
      const assignmentAverage = !assignmentError && assignmentPercents.length ? Math.round(assignmentPercents.reduce((sum, score) => sum + score, 0) / assignmentPercents.length) : null;
      const completedCourses = act.filter((enrollment) => S.prog[enrollment.course_id]?.eligible).length;
      const lessonDone = act.reduce((sum, row) => sum + Number(S.prog[row.course_id]?.lessons_done || 0), 0);
      const lessonTotal = act.reduce((sum, row) => sum + Number(S.prog[row.course_id]?.lessons_total || 0), 0);
      const lessonEngagement = lessonTotal ? Math.round(lessonDone / lessonTotal * 100) : 0;
      const submittedAssignmentIds = new Set((mySubmissions || []).map((submission) => submission.assignment_id));
      const timeline = [
        ...(upcomingAssignments || []).filter((assignment) => !submittedAssignmentIds.has(assignment.id)).map((assignment) => ({ title: assignment.title, detail: act.find((enrollment) => enrollment.course_id === assignment.course_id)?.course.title || 'Course assignment', at: assignment.due_at, kind: 'assignment' })),
        ...(upcomingEvents || []).map((event) => ({ title: event.title, detail: event.location || 'Upcoming event', at: event.starts_at, kind: 'event' })),
      ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()).slice(0, 5);
      const metric = (label, value, detail) => `<div class="dashboard-metric"><span>${label}</span><strong>${value}</strong><small>${detail}</small></div>`;
      return `<section class="dashboard-welcome"><div><span class="eyebrow">Your learning space</span><h2>Welcome back, ${esc((me.full_name || 'learner').split(' ')[0])}</h2><p>Pick up where you left off and keep your learning moving.</p></div><a class="btn btn-lime" href="courses.html">Explore courses</a></section><div class="kpis"><button class="kpi lime" data-go="courses"><span>Active courses</span><b>${act.length}</b><small>Keep building your skills</small></button><button class="kpi" data-go="lessons"><span>Average progress</span><b>${avg}%</b><small>Across your active courses</small></button><button class="kpi" data-go="certificates"><span>Certificates</span><b>${certs || 0}</b><small>Your achievements</small></button><button class="kpi" data-go="notifications"><span>Unread notifications</span><b>${unread || 0}</b><small>Updates waiting for you</small></button></div>
      <section class="dashboard-metrics" aria-label="Academic performance and learning engagement"><article class="panel dashboard-metric-group"><span class="dashboard-kicker">Academic performance</span><h2>Assessment results</h2><p class="muted">Best percentage score per assessment. Lesson activity is separate from grades.</p><div class="dashboard-metric-grid">${metric('Module quiz average', quizAverage === null ? '—' : `${quizAverage}%`, quizError ? 'Results temporarily unavailable' : quizBest.size ? `${quizBest.size} module quizzes with results` : 'No module quiz results yet')}${metric('Final assessment average', finalAverage === null ? '—' : `${finalAverage}%`, quizError ? 'Results temporarily unavailable' : finalBest.size ? `${finalBest.size} final assessments with results` : 'No final assessment results yet')}${metric('Assignment average', assignmentAverage === null ? '—' : `${assignmentAverage}%`, assignmentError ? 'Results temporarily unavailable' : assignmentPercents.length ? `${assignmentPercents.length} graded assignments` : 'No graded assignments yet')}${metric('Completed courses', completedCourses, 'Courses meeting published completion requirements')}</div><p class="hint">Each course certificate shows a 1.0–5.0 GPA. Exams and graded non-project work make up half the score; instructor-graded projects make up the other half. Missing project work counts as zero, but does not block a certificate.</p><button class="btn btn-outline btn-sm" data-go="results">View academic history</button></article><article class="panel dashboard-metric-group"><span class="dashboard-kicker">Learning engagement</span><h2>Lesson completion</h2><p class="muted">Progress can change with activity; earned academic results do not.</p>${metric('Lessons completed', `${lessonDone}/${lessonTotal}`, `${lessonEngagement}% of lessons in active courses`)}<div class="bar lime" role="progressbar" aria-label="Lesson completion" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${lessonEngagement}"><i style="width:${lessonEngagement}%"></i></div>${metric('Last lesson completed', lessonActivityError ? '—' : latestLesson?.[0]?.completed_at ? fmtDate(latestLesson[0].completed_at) : '—', lessonActivityError ? 'Activity temporarily unavailable' : latestLesson?.[0]?.completed_at ? 'Learning engagement only' : 'No completed lesson recorded yet')}<button class="btn btn-outline btn-sm" data-go="lessons">Continue lessons</button></article></section>
      <div class="dashboard-overview-grid"><div class="panel dashboard-learning"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Your workspace</span><h2>Continue learning</h2><p class="muted">Jump back into one of your courses.</p></div><button class="btn btn-outline btn-sm" data-go="courses">All courses</button></div>${act.length ? act.map((e) => `<div class="course-progress"><div class="course-progress-art" aria-hidden="true">${icon('book', '', 25)}</div><div><h3>${esc(e.course.title)}</h3>${e.course.lessons_start_at && new Date(e.course.lessons_start_at) > new Date() ? `<p class="alert info">Lessons and materials open ${fmtDate(e.course.lessons_start_at)}. Course outline is available now.</p>` : ''}${bar(S.prog[e.course_id]?.percent || 0)}${cpStats(S.prog[e.course_id])}<a class="btn btn-dark btn-sm" style="margin-top:12px" href="course.html?id=${esc(e.course.slug)}&learn=1">${e.course.lessons_start_at && new Date(e.course.lessons_start_at) > new Date() ? 'View course outline' : 'Continue learning'}</a></div></div>`).join('') : needCourse()}</div><div class="dashboard-side-stack"><section class="panel dashboard-schedule"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Your calendar</span><h2>Coming up</h2></div></div>${timeline.length ? `<div class="dashboard-timeline">${timeline.map((item) => `<article class="dashboard-timeline-item"><span class="dashboard-timeline-mark">${icon(item.kind === 'assignment' ? 'file' : 'calendar', '', 17)}</span><div><strong>${esc(item.title)}</strong><small>${esc(item.detail)}</small><time>${fmtDate(item.at, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></div></article>`).join('')}</div>` : `<p class="muted dashboard-empty-copy">${upcomingAssignmentsError || upcomingEventsError ? 'Upcoming items are temporarily unavailable.' : 'No upcoming assignment deadlines or events.'}</p>`}<div class="dashboard-schedule-actions"><button class="btn btn-outline btn-sm" data-go="assignments">Assignments</button><button class="btn btn-ghost btn-sm" data-go="events">Events</button></div></section><section class="panel dashboard-profile-card"><span class="dashboard-kicker">Your profile</span><h2>${esc(me.full_name || 'Learner')}</h2><p>${esc(me.email)}</p><a class="btn btn-outline btn-sm" data-go="settings">Account settings</a></section></div></div>`;
    },
    async ai() {
      const transcript = aiConversation.map((turn) => `<article class="ai-turn ${turn.role}"><strong>${turn.role === 'user' ? 'You' : 'Courssins AI'}</strong><p>${esc(turn.text)}</p></article>`).join('');
      return `<section class="panel ai-assistant"><div class="ai-assistant-head"><span class="dashboard-action-icon">${icon('sparkle', '', 20)}</span><div><span class="dashboard-kicker">Learning support</span><h2>AI learning assistant</h2><p class="muted">Ask for an explanation, an example, programming help, or a hint to get unstuck.</p></div></div><div class="ai-notice">AI responses can make mistakes. Use this assistant to learn concepts; tutors remain the source for course decisions and grades.</div><div class="ai-transcript" id="aiTranscript" aria-live="polite">${transcript || '<div class="ai-empty"><strong>What are you learning today?</strong><p>Try “Explain network ports with a simple example” or “Give me a hint for planning my project.”</p></div>'}</div><form id="studentAiForm" class="ai-compose"><label class="sr-only" for="studentAiInput">Ask the learning assistant</label><textarea class="input" id="studentAiInput" maxlength="6000" rows="3" placeholder="Ask a learning question…" required></textarea><button class="btn btn-lime" type="submit">${icon('arrow-right', '', 16)} Ask</button></form><p class="hint">Free access is limited to 8 requests per account per day and 32 across the platform.</p></section>`;
    },
    async community() {
      const { data, error } = await supabase.from('community_groups').select('id,title,description,category,platform,invite_url,image_url,course_id,sort_order,course:courses(title)').eq('is_active',true).order('sort_order').order('title');
      if (error) return empty('Community groups unavailable', 'We could not load the community directory. Please try again later.');
      return data?.length ? `<div class="dashboard-section-head"><div><span class="dashboard-kicker">Learn together</span><h2>Community groups</h2><p class="muted">Find an active WhatsApp or Telegram group for your interests.</p></div></div><div class="community-card-grid">${data.map((group) => `<article class="community-card">${group.image_url ? `<img src="${esc(group.image_url)}" alt="" loading="lazy">` : `<div class="community-card-mark">${icon('users','',24)}</div>`}<span class="chip">${esc(group.category)}</span><h3>${esc(group.title)}</h3><p>${esc(group.description || 'Connect with other Courssins learners.')}</p>${group.course?.title ? `<small>For ${esc(group.course.title)} learners</small>` : '<small>Open to all learners</small>'}<a class="btn btn-lime btn-sm" href="${esc(group.invite_url)}" target="_blank" rel="noopener noreferrer">Join on ${group.platform === 'whatsapp' ? 'WhatsApp' : 'Telegram'} ${icon('external','',15)}</a></article>`).join('')}</div>` : empty('No community groups yet', 'Active learner groups will appear here when they are available.');
    },
    async courses() {
      const en = await loadEnrolls(); if (!en.length) return needCourse('You have not enrolled in a course yet.');
      return `<div class="tools"><span class="grow"></span><a class="btn btn-lime btn-sm" href="courses.html">${icon('plus', '', 16)} Add a course</a></div><div class="list">${en.map((e) => `<div class="list-item"><div class="grow"><h3>${esc(e.course.title)}</h3>${e.course.lessons_start_at ? `<p class="muted">Lessons and materials start ${fmtDate(e.course.lessons_start_at)}</p>` : `<p class="muted">Lesson start date has not been set yet.</p>`}<p class="muted" style="font-size:.9rem">${esc(e.course.duration)} · enrolled ${fmtDate(e.enrolled_at)}</p>${e.status === 'active' ? `${bar(S.prog[e.course_id]?.percent || 0)}${cpStats(S.prog[e.course_id])}` : ''}</div>
      <span class="badge ${e.status === 'active' || S.certCourses.includes(e.course_id) ? 'ok' : 'warn'}">${S.certCourses.includes(e.course_id) ? 'Certified · access retained' : e.status === 'active' ? 'Unlocked' : e.status === 'pending' ? 'Awaiting payment' : 'Cancelled'}</span>
      ${e.status === 'active' || S.certCourses.includes(e.course_id) ? `<a class="btn btn-dark btn-sm" href="course.html?id=${esc(e.course.slug)}&learn=1">Continue learning</a>` : e.status === 'pending' ? `<a class="btn btn-outline btn-sm" href="course.html?id=${esc(e.course.slug)}">View outline</a><a class="btn btn-lime btn-sm" href="course.html?id=${esc(e.course.slug)}&enroll=1">Complete payment</a>` : ''}</div>`).join('')}</div>`;
    },
    async lessons(courseId) {
      const enrolled = await loadEnrolls();
      courseId = courseId || S.lessonCourse || enrolled[0]?.course_id; S.lessonCourse = courseId;
      const selectedCourse = enrolled.find((e) => e.course_id === courseId);
      const act = enrolled.filter((e) => e.status === 'active' || S.certCourses.includes(e.course_id));
      if (!selectedCourse) return needCourse();
      if (selectedCourse.status === 'pending' || selectedCourse.course?.lessons_start_at && new Date(selectedCourse.course.lessons_start_at) > new Date()) {
        const { data: outline } = await supabase.from('course_modules').select('title,summary,topics,position').eq('course_id', courseId).order('position');
        const startNotice = selectedCourse.course?.lessons_start_at ? `Lessons and materials start ${fmtDate(selectedCourse.course.lessons_start_at)}.` : 'Lesson access is pending enrollment payment.';
        return `<div class="panel"><div class="alert info"><strong>${startNotice}</strong> Videos, notes and materials are not available yet. You can review the outline now.</div><h2>Course outline · ${esc(selectedCourse.course.title)}</h2>${(outline || []).map((m) => `<article class="list-item"><div><h3>Module ${m.position}: ${esc(m.title)}</h3>${m.summary ? `<p>${esc(m.summary)}</p>` : ''}${Array.isArray(m.topics) ? `<p class="muted">${m.topics.map(esc).join(' · ')}</p>` : ''}</div></article>`).join('') || '<p class="muted">The tutor has not added an outline yet.</p>'}</div>`;
      }
      if (selectedCourse.status !== 'active' && !S.certCourses.includes(courseId)) return needCourse();
      if (!act.some((e) => e.course_id === courseId)) return needCourse();
      const [{ data: ls }, { data: pr }, { data: mods }, { data: resources }, { data: quizzes }, { data: quizResults }] = await Promise.all([supabase.from('lessons').select('*').eq('course_id', courseId).order('position'), supabase.from('course_progress').select('lesson_id').eq('course_id', courseId).eq('user_id', me.id), supabase.from('course_modules').select('id,title,position').eq('course_id', courseId).order('position'), supabase.from('course_resources').select('*').eq('course_id', courseId).eq('published', true).order('created_at'), supabase.from('exams').select('id,course_id,module_id,title,instructions,duration_min,pass_mark,is_final').eq('course_id', courseId).eq('published', true).eq('is_final', false), supabase.from('exam_results').select('exam_id,score,passed').eq('user_id', me.id)]);
      S.exams = quizzes || [];
      const resourceLinks = await Promise.all((resources || []).map(async (resource) => {
        if (resource.object_path) {
          const { data } = await supabase.storage.from('course-materials').createSignedUrl(resource.object_path, 3600);
          return { ...resource, href: data?.signedUrl || '' };
        }
        return { ...resource, href: /^https?:\/\//i.test(resource.external_url || '') ? resource.external_url : '' };
      }));
      const done = new Set((pr || []).map((r) => r.lesson_id));
      const group = (mods || []).map((m, index) => {
        const moduleLessons = (ls || []).filter((l) => l.module_id === m.id);
        const moduleQuiz = (quizzes || []).find((q) => q.module_id === m.id);
        const resultRows = moduleQuiz ? (quizResults || []).filter((r) => r.exam_id === moduleQuiz.id) : [];
        const passed = resultRows.some((r) => r.passed);
        const ready = moduleLessons.length > 0 && moduleLessons.every((l) => done.has(l.id));
        const quizRow = moduleQuiz ? `<div class="list-item" style="margin-top:12px"><div class="grow"><h3>${esc(moduleQuiz.title)}</h3><p class="muted" style="font-size:.9rem">Module quiz · ${moduleQuiz.duration_min} min · pass mark ${moduleQuiz.pass_mark}%${resultRows.length ? ` · best score ${Math.max(...resultRows.map((r) => Number(r.score)))}%` : ''}</p></div><span class="badge ${passed ? 'ok' : resultRows.length ? 'warn' : ''}">${passed ? 'Passed' : resultRows.length ? 'Not passed yet' : ready ? 'Ready' : `${done.size && moduleLessons.length ? moduleLessons.filter((l) => done.has(l.id)).length : 0}/${moduleLessons.length} sections complete`}</span><button class="btn ${ready && !passed ? 'btn-lime' : 'btn-outline'} btn-sm" data-exam="${moduleQuiz.id}" ${ready && !passed ? '' : 'disabled'}>${passed ? 'Passed' : resultRows.length ? 'Retake quiz' : 'Start quiz'}</button></div>` : '';
        return `<details class="acc" ${index === 0 ? 'open' : ''}><summary>Module ${m.position}: ${esc(m.title)}</summary><div class="acc-body">${moduleLessons.map((l) => `<a class="lesson ${done.has(l.id) ? 'done' : ''}" href="learn.html?lesson=${l.id}" style="text-decoration:none;color:inherit"><span class="dot">${done.has(l.id) ? icon('check', '', 14) : ''}</span><div style="flex:1"><strong>${esc(l.title)}</strong>${l.duration_min ? `<div class="muted" style="font-size:.85rem">${l.duration_min} min</div>` : ''}</div>${icon('arrow-right', '', 18)}</a>`).join('') || '<p class="muted">Your tutor has not published sections for this module yet.</p>'}${quizRow}</div></details>`;
      }).join('');
      const resourceList = resourceLinks.length ? `<section class="block"><h3>Course resources</h3><div class="list">${resourceLinks.map((resource) => `<div class="list-item"><div class="grow"><h4>${esc(resource.title)}</h4><p class="muted">${esc(resource.description || resource.resource_type)}</p></div>${resource.href ? `<a class="btn btn-dark btn-sm" href="${esc(resource.href)}" target="_blank" rel="noopener noreferrer">Open ${icon('external', '', 16)}</a>` : '<span class="muted">File unavailable</span>'}</div>`).join('')}</div></section>` : '';
      return `<div class="tools"><label for="lsCourse" class="label">Course</label><select class="input" id="lsCourse" style="max-width:420px">${act.map((e) => `<option value="${e.course_id}" ${e.course_id === courseId ? 'selected' : ''}>${esc(e.course.title)}</option>`).join('')}</select></div><div class="panel">${bar(S.prog[courseId]?.percent || 0)}${group || empty('No lessons yet', 'Your tutor has not published lessons for this course.')}${resourceList}</div>`;
    },
    async assignments() {
      const act = await active(); if (!act.length) return needCourse();
      const ids = act.map((e) => e.course_id);
      const [{ data: as }, { data: subs }] = await Promise.all([supabase.from('assignments').select('*').in('course_id', ids).order('position'), supabase.from('assignment_submissions').select('*').eq('user_id', me.id)]);
      S.assign = as || []; S.subs = Object.fromEntries((subs || []).map((s) => [s.assignment_id, s]));
      if (!S.assign.length) return empty('No assignments yet', 'Assignments appear here when your tutor publishes them.');
      return `<div class="list">${S.assign.map((a) => { const s = S.subs[a.id]; return `<div class="list-item"><div class="grow"><h3>${a.is_project ? 'Project · ' : ''}${esc(a.title)}</h3><p class="muted" style="font-size:.9rem">${esc(act.find((e) => e.course_id === a.course_id)?.course.title)} · max ${a.max_score} points${a.due_at ? ` · due ${fmtDate(a.due_at)}` : ''}</p>${a.attachment_url ? `<p><a href="${esc(a.attachment_url)}" target="_blank" rel="noopener noreferrer">Open tutor attachment</a></p>` : ''}${s?.status === 'graded' ? `<p style="margin-top:6px"><strong>Score ${s.score}/${a.max_score}</strong>${s.feedback ? ` · ${esc(s.feedback)}` : ''}</p>` : ''}</div><span class="badge ${s ? (s.status === 'graded' ? 'ok' : 'warn') : ''}">${s ? (s.status === 'graded' ? 'Tutor checked' : 'Submitted') : 'Not submitted'}</span><button class="btn btn-dark btn-sm" data-assign="${a.id}">${s ? (s.status === 'graded' ? 'View' : 'Edit submission') : 'Submit'}</button></div>`; }).join('')}</div>`;
    },
    async 'grade-history'() {
      const { data: history, error } = await supabase.from('assignment_grade_history').select('*').eq('learner_id', me.id).order('created_at', { ascending: false }).limit(100);
      if (error) return empty('Grade history unavailable', 'Apply the assignment grade history migration to enable this record.');
      if (!history?.length) return empty('No grade changes recorded', 'Official assignment grades and later changes will appear here.');
      const assignmentIds = [...new Set(history.map((row) => row.assignment_id))];
      const { data: assignments } = await supabase.from('assignments').select('id,title,max_score,course:courses(title)').in('id', assignmentIds);
      const byAssignment = Object.fromEntries((assignments || []).map((row) => [row.id,row]));
      const formatScore = (value) => value === null ? '—' : String(value);
      return `<div class="notification-list">${history.map((row) => { const assignment = byAssignment[row.assignment_id]; const actionLabel = row.action === 'baseline_snapshot' ? 'Grade at history setup' : row.action === 'grade_created' ? 'Grade recorded' : row.action === 'grade_deleted' ? 'Grade removed' : 'Grade updated'; return `<article class="notification-card"><span class="notification-icon">${icon('chart','',18)}</span><div class="notification-content"><div class="notification-title-row"><h3>${esc(assignment?.title || 'Assignment record')}</h3><span class="notification-state">${actionLabel}</span></div><p class="muted">${esc(assignment?.course?.title || 'Course record')} · ${fmtDate(row.created_at)}</p><p><strong>Score:</strong> ${formatScore(row.old_score)} → ${formatScore(row.new_score)} / ${row.maximum_score ?? assignment?.max_score ?? '—'}</p>${row.old_feedback || row.new_feedback ? `<details><summary>Feedback history</summary><p><strong>Before:</strong> ${esc(row.old_feedback || 'No feedback')}</p><p><strong>After:</strong> ${esc(row.new_feedback || 'No feedback')}</p></details>` : ''}</div></article>`; }).join('')}</div>`;
    },
    async exams() {
      const act = await active(); if (!act.length) return needCourse();
      const ids = act.map((e) => e.course_id);
      const [{ data: ex }, { data: rs }] = await Promise.all([supabase.from('exams').select('*, module:course_modules(title,position)').in('course_id', ids).eq('published', true).order('is_final').order('module_id'), supabase.from('exam_results').select('*').eq('user_id', me.id).order('taken_at', { ascending: false })]);
      S.exams = ex || [];
      if (!S.exams.length) return empty('No quizzes yet', 'Module and final course quizzes will appear here when your tutor publishes them.');
      return `<div class="list">${S.exams.map((x) => { const r = (rs || []).filter((y) => y.exam_id === x.id); const best = r.length ? Math.max(...r.map((y) => Number(y.score))) : null; const passed = r.some((y) => y.passed);
        const kind = x.is_final ? 'Final course quiz' : x.module?.title ? `Module ${x.module.position}: ${x.module.title}` : 'Course quiz';
        return `<div class="list-item"><div class="grow"><h3>${esc(x.title)}</h3><p class="muted" style="font-size:.9rem">${esc(kind)} · ${x.duration_min} min · pass mark ${x.pass_mark}%${best !== null ? ` · best score ${best}%` : ''}</p></div><span class="badge ${passed ? 'ok' : r.length ? 'warn' : ''}">${passed ? 'Passed' : r.length ? 'Not passed yet' : 'Not taken'}</span><button class="btn btn-dark btn-sm" data-exam="${x.id}">${r.length ? 'Retake quiz' : 'Start quiz'}</button></div>`; }).join('')}</div>`;
    },
    async results() {
      const [{ data: rs }, { data: subs }] = await Promise.all([supabase.from('exam_results').select('*, exam:exams(title,is_final)').eq('user_id', me.id).order('taken_at', { ascending: false }), supabase.from('assignment_submissions').select('*, a:assignments(title,max_score)').eq('user_id', me.id).eq('status', 'graded')]);
      const rows = [...(rs || []).map((r) => [r.exam?.title, r.exam?.is_final ? 'Final assessment' : 'Module quiz', `${r.score}%`, r.passed ? 'Passed' : 'Not passed', r.taken_at]), ...(subs || []).map((s) => [s.a?.title, 'Assignment', `${s.score}/${s.a?.max_score}`, 'Graded', s.graded_at || s.submitted_at])];
      return rows.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>Item</th><th>Type</th><th>Score</th><th>Outcome</th><th>Date</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${esc(r[0])}</td><td>${r[1]}</td><td>${esc(r[2])}</td><td>${r[3]}</td><td>${fmtDate(r[4])}</td></tr>`).join('')}</tbody></table></div>` : empty('No results yet', 'Your quiz scores and graded assignments will be listed here.');
    },
    async certificates() {
      await loadEnrolls();
      const { data: certs } = await supabase.from('certificates').select('*').eq('user_id', me.id); S.certs = certs || [];
      const eligible = S.enrolls.filter((e) => e.status === 'active' && S.prog[e.course_id]?.eligible && !S.certs.find((c) => c.course_id === e.course_id));
      return `${eligible.map((e) => `<div class="alert ok" style="display:flex;justify-content:space-between;gap:12px;align-items:center;flex-wrap:wrap">You completed ${esc(e.course.title)}.<button class="btn btn-dark btn-sm" data-claim="${e.course_id}">Get certificate</button></div>`).join('')}
      ${S.certs.length ? `<div class="list">${S.certs.map((c) => `<div class="list-item"><div class="grow"><h3>${esc(c.course_title)}</h3><p class="muted" style="font-size:.9rem">${c.gpa == null ? 'GPA pending' : `GPA ${Number(c.gpa).toFixed(1)}`}${c.award_title ? ` · ${esc(c.award_title)}` : ''} · No. ${esc(c.certificate_number)} · completed ${fmtDate(c.completed_at)}</p></div><span class="badge ${c.status === 'valid' ? 'ok' : 'err'}">${c.status}</span><button class="btn btn-dark btn-sm" data-cert="${c.id}">View</button></div>`).join('')}</div>` : eligible.length ? '' : empty('No certificates yet', 'Complete every lesson, required assignment and examination in a course to earn its certificate. Projects affect GPA but are not required for certificate eligibility.')}`;
    },
    async library() {
      const { data } = await supabase.from('library').select('*').eq('published', true).order('created_at', { ascending: false });
      return data?.length ? `<div class="list">${data.map((l) => `<div class="list-item"><div class="grow"><h3>${esc(l.title)}</h3><p class="muted" style="font-size:.9rem">${esc(l.description)}</p></div><span class="chip" style="text-transform:capitalize">${esc(l.type)}</span><a class="btn btn-dark btn-sm" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">Open ${icon('external', '', 16)}</a></div>`).join('')}</div>` : empty('Library is empty', 'Resources will appear here.');
    },
    async events() {
      const { data } = await supabase.from('events').select('*').eq('published', true).order('starts_at');
      return data?.length ? `<div class="list">${data.map((e) => `<div class="list-item"><div class="grow"><h3>${esc(e.title)}</h3><p class="muted" style="font-size:.9rem">${fmtDate(e.starts_at, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}${e.location ? ` · ${esc(e.location)}` : ''}</p><p>${esc(e.description)}</p></div>${e.url ? `<a class="btn btn-outline btn-sm" href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">Details</a>` : ''}<button class='btn btn-lime btn-sm' data-book-event="${e.id}">Book ticket</button></div>`).join('')}</div>` : empty('No upcoming events', 'Workshops and open days will be listed here.');
    },
    async tickets() {
      const { data, error } = await supabase.from('event_tickets').select('*, event:events(title,starts_at,location)').eq('user_id', me.id).order('created_at', { ascending: false });
      if (error) return empty('Tickets unavailable', 'We could not load your event tickets. Please retry.');
      return data?.length ? `<div class="list">${data.map((ticket) => `<article class="list-item"><div class="grow"><h3>${esc(ticket.event?.title || 'Event')}</h3><p>${fmtDate(ticket.event?.starts_at)} · ${esc(ticket.event?.location || '')}</p><p>Ticket code: <strong>${esc(ticket.ticket_code)}</strong></p><span class="badge ${ticket.status === 'valid' ? 'ok' : ticket.status === 'pending' ? 'warn' : 'err'}">${esc(ticket.status)}</span>${ticket.status === 'valid' ? '<p class="muted">Show this code to an event manager at check-in.</p>' : ''}</div></article>`).join('')}</div>` : empty('No event tickets yet', 'Book a ticket from Events to see it here.');
    },
    async career() {
      const enrolled = await active();
      if (!enrolled.length) return needCourse();
      const ids = enrolled.map((item) => item.course_id);
      const [{ data: projects }, { data: submissions }, { data: profile }] = await Promise.all([
        supabase.from('assignments').select('id,course_id,title,due_at,max_score').in('course_id', ids).eq('is_project', true).eq('is_published', true).order('position'),
        supabase.from('assignment_submissions').select('assignment_id,status,score,feedback,submitted_at').eq('user_id', me.id),
        supabase.from('profiles').select('full_name,email,phone,country').eq('id', me.id).maybeSingle(),
      ]);
      const submitted = new Map((submissions || []).map((row) => [row.assignment_id, row]));
      return `<section class="panel"><span class="dashboard-kicker">Career portfolio</span><h2>Build a CV from your skills</h2><p class="muted">Choose how to describe your experience. Your academic results and learning activity remain separate.</p><form id="cvForm" class="cv-form"><div class="row-2"><div class="field"><label for="cvName">Name</label><input class="input" id="cvName" value="${esc(profile?.full_name || me.full_name || '')}"></div><div class="field"><label for="cvRole">Target role</label><input class="input" id="cvRole" placeholder="e.g. Junior web developer"></div></div><div class="row-2"><div class="field"><label for="cvEmail">Email</label><input class="input" id="cvEmail" type="email" value="${esc(profile?.email || me.email || '')}"></div><div class="field"><label for="cvPhone">Phone</label><input class="input" id="cvPhone" value="${esc(profile?.phone || '')}"></div></div><div class="field"><label for="cvSummary">Professional summary</label><textarea class="input" id="cvSummary" maxlength="2000"></textarea></div><div class="field"><label for="cvSkills">Skills</label><textarea class="input" id="cvSkills" placeholder="One skill per line"></textarea></div><button class="btn btn-lime" type="submit">Create printable CV</button></form></section><section class="panel"><h2>Reviewed course projects</h2><div class="list">${(projects || []).map((project) => { const sub = submitted.get(project.id); return `<article class="list-item"><div class="grow"><h3>${esc(project.title)}</h3><small>${esc(enrolled.find((item) => item.course_id === project.course_id)?.course.title || '')}</small>${sub?.feedback ? `<p>${esc(sub.feedback)}</p>` : ''}</div><span class="badge ${sub?.status === 'graded' ? 'ok' : sub ? 'warn' : ''}">${sub?.status === 'graded' ? `Reviewed · ${sub.score}/${project.max_score}` : sub ? 'Submitted' : 'Not submitted'}</span></article>`; }).join('') || '<p class="muted">Tutor-reviewed projects will appear here when available.</p>'}</div></section>`;
    },
    async payments() {
      const { data } = await supabase.from('payments').select('*, course:courses(title)').eq('user_id', me.id).order('created_at', { ascending: false });
      const pend = (data || []).some((p) => p.status === 'pending');
      return data?.length ? `${pend ? `<div class="alert info">A pending payment unlocks your course only after it is verified. If you have just paid, wait a minute and <button class="btn btn-ghost btn-sm" data-go="payments">Refresh</button></div>` : ''}<div class="table-wrap"><table class="data"><thead><tr><th>Date</th><th>Course</th><th>Amount</th><th>Reference</th><th>Status</th></tr></thead><tbody>${data.map((p) => `<tr><td>${fmtDate(p.created_at)}</td><td>${esc(p.course?.title)}</td><td>${money(p.amount, p.currency)}</td><td>${esc(p.reference)}</td><td><span class="badge ${p.status === 'success' ? 'ok' : p.status === 'pending' ? 'warn' : 'err'}">${p.status}</span></td></tr>`).join('')}</tbody></table></div>` : empty('No payments yet', 'Payments for your enrolments will be listed here.');
    },
    async notifications() {
      const { data } = await supabase.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(50);
      return data?.length ? `<div class="tools"><span class="grow"></span><button class="btn btn-ghost btn-sm" data-readall>Mark all as read</button></div><div class="list">${data.map((n) => `<div class="list-item" style="${n.read ? '' : 'border-color:var(--ink);background:#fbfff0'}"><div class="grow"><h3>${esc(n.title)}</h3><p class="muted" style="font-size:.95rem">${esc(n.body)}</p><p class="muted" style="font-size:.8rem;margin-top:4px">${fmtDate(n.created_at)}</p></div>${n.link ? `<a class="btn btn-outline btn-sm" href="${esc(n.link)}">Open</a>` : ''}</div>`).join('')}</div>` : empty('No notifications', 'Updates about payments, grades and certificates show up here.');
    },
    async settings() {
      const { data: preferences, error: preferenceError } = await supabase.from('notification_preferences').select('*').eq('user_id', me.id).maybeSingle();
      const { data: policyConsents, error: policyConsentError } = await supabase.from('user_policy_consents').select('policy_slug,policy_version,accepted_at,acceptance_source').eq('user_id', me.id).order('accepted_at', { ascending: false });
      const prefChecked = (key) => preferences?.[key] !== false ? 'checked' : '';
      const preferenceForm = preferenceError ? '<div class="alert info">Notification preferences are unavailable. Apply the learning notifications database migration to enable them.</div>' : `<form id="notificationPrefsForm"><div class="notification-pref-grid"><label class="notification-pref"><input type="checkbox" name="course_updates" ${prefChecked('course_updates')}><span>Course announcements and new lessons</span></label><label class="notification-pref"><input type="checkbox" name="assignment_updates" ${prefChecked('assignment_updates')}><span>Assignment updates and grading</span></label><label class="notification-pref"><input type="checkbox" name="assessment_results" ${prefChecked('assessment_results')}><span>Quiz results</span></label><label class="notification-pref"><input type="checkbox" name="event_updates" ${prefChecked('event_updates')}><span>Event tickets and updates</span></label><label class="notification-pref"><input type="checkbox" name="general" ${prefChecked('general')}><span>Other platform notices</span></label><label class="notification-pref"><input type="checkbox" name="email_updates" ${prefChecked('email_updates')}><span>Email me these platform notifications</span></label></div><button class="btn btn-dark" type="submit">Save notification preferences</button></form>`;
      const policyHistory = policyConsentError ? '<p class="muted">Policy acceptance history is unavailable. Apply the mandatory policy records migration to enable it.</p>' : policyConsents?.length ? `<div class="list">${policyConsents.map((row) => `<div class="list-item"><div class="grow"><h3>${row.policy_slug === 'terms-and-conditions' ? 'Terms and Conditions' : 'Privacy Policy'}</h3><p class="muted">Accepted ${fmtDate(row.accepted_at)} · Version ${esc(row.policy_version.slice(0, 12))} · ${row.acceptance_source === 'staff_invite' ? 'Staff invitation' : row.acceptance_source === 'signup_google' ? 'Google signup' : 'Email signup'}</p></div><a class="btn btn-outline btn-sm" href="page.html?slug=${encodeURIComponent(row.policy_slug)}">View current policy</a></div>`).join('')}</div>` : '<p class="muted">No policy acceptance records are available for this account.</p>';
      return `<div class="panel" style="max-width:640px"><h2>Profile</h2><form id="profForm" novalidate><div class="field"><label for="pName">Full name</label><input class="input" id="pName" value="${esc(me.full_name)}" required maxlength="120"></div><div class="field"><label for="pMail">Email</label><input class="input" id="pMail" value="${esc(me.email)}" disabled><span class="hint">Email changes are handled by support.</span></div><div class="row-2"><div class="field"><label for="pPhone">Phone</label><input class="input" id="pPhone" value="${esc(me.phone || '')}" maxlength="40"></div><div class="field"><label for="pCountry">Country</label><input class="input" id="pCountry" value="${esc(me.country || '')}" maxlength="80"></div></div><button class="btn btn-dark" type="submit">Save changes</button></form></div>
      <div class="panel" style="max-width:640px"><h2>Notification preferences</h2><p class="muted">Choose which platform updates you receive in-app and by email. You can change these any time.</p>${preferenceForm}<p class="hint">Email updates require the institute’s email delivery service to be configured. Authentication and account-security emails are controlled separately.</p></div>
      <div class="panel" style="max-width:640px"><h2>Policy acceptance history</h2><p class="muted">This shows the Terms and Privacy versions recorded for your account.</p>${policyHistory}</div>
      <div class="panel" style="max-width:640px"><h2>Advertising preferences</h2><p class="muted">Choose whether you want contextual, non-personalized institute campaigns and which categories can appear. This choice is optional and separate from account terms.</p><button class="btn btn-dark" type="button" data-edit-ad-preferences>Manage advertising choices</button></div>
      <div class="panel" style="max-width:640px"><h2>Change password</h2><form id="pwForm" novalidate><div class="field"><label for="pw1">New password</label><input class="input" id="pw1" type="password" autocomplete="new-password" minlength="8"></div><button class="btn btn-dark" type="submit">Update password</button></form></div>`;
    },
  };
  async function show(tab, arg) {
    if (!V[tab]) tab = 'overview';
    $('sideNav').querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab));
    $('panelTitle').textContent = TABS.find((t) => t[0] === tab)[1]; toggleSide(false); busyPanel();
    try { $('panel').innerHTML = await V[tab](arg); } catch (e) { console.error(e); $('panel').innerHTML = empty('Something went wrong', 'We could not load this section. Please refresh and try again.'); }
    $('panel').querySelector('.bar i, .ring-progress') && requestAnimationFrame(() => $('panel').querySelectorAll('.bar i').forEach((i) => { const w = i.style.width; i.style.width = '0'; requestAnimationFrame(() => (i.style.width = w)); }));
    if (location.hash.slice(1).split('?')[0] !== tab) history.replaceState(null, '', `#${tab}`);
  }
  const route = () => show(location.hash.slice(1).split('?')[0] || 'overview');
  addEventListener('hashchange', route);

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-tab],[data-go],[data-open-ai],[data-lesson],[data-assign],[data-exam],[data-claim],[data-cert],[data-download-cert],[data-book-event],[data-readall]'); if (!t) return;
    if (t.dataset.tab) return void show(t.dataset.tab);
    if (t.dataset.go) return void show(t.dataset.go, t.dataset.course);
    if (t.dataset.openAi !== undefined) return void setAiDockOpen(aiDock.hidden);
    if (t.dataset.lesson) return location.assign('learn.html?lesson=' + encodeURIComponent(t.dataset.lesson));
    if (t.dataset.assign) return openAssignment(t.dataset.assign);
    if (t.dataset.exam) return openExam(t.dataset.exam);
    if (t.dataset.claim) { setBusy(t, true, 'Issuing'); const { error } = await supabase.rpc('claim_certificate', { p_course: t.dataset.claim }); if (error) { setBusy(t, false); return toast(error.message, 'err'); } toast('Certificate issued', 'ok'); return void show('certificates'); }
    if (t.dataset.cert) return openCert(t.dataset.cert);
    if (t.dataset.downloadCert) return openCert(t.dataset.downloadCert);
    if (t.dataset.bookEvent) {
      setBusy(t, true, 'Booking');
      const { data, error } = await supabase.rpc('book_event_ticket', { p_event: t.dataset.bookEvent });
      if (error) { setBusy(t, false); return toast(error.message, 'err'); }
      if (data.status === 'valid') { toast(`Ticket booked: ${data.ticket_code}`, 'ok'); return void show('tickets'); }
      if (!CONFIG.PAYMENT_INIT_URL) { setBusy(t, false); return modal({ title: 'Ticket payment pending', body: `<p>Your ticket code is <strong>${esc(data.ticket_code)}</strong>. Payment has not been configured.</p><p>Payment reference: ${esc(data.reference)} · ${money(data.amount, data.currency)}</p>` }); }
      try {
        const { data: auth } = await supabase.auth.getSession();
        const response = await fetch(CONFIG.PAYMENT_INIT_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.session.access_token}` }, body: JSON.stringify({ reference: data.reference, callback_url: `${location.origin}/dashboard.html#tickets` }) });
        const result = await response.json();
        if (!response.ok || !result.authorization_url) throw new Error('Ticket payment could not start');
        location.assign(result.authorization_url);
      } catch { setBusy(t, false); toast('Ticket payment could not start. Please try again later.', 'err'); }
      return;
    }
    if (t.dataset.readall) { await supabase.from('notifications').update({ read: true }).eq('user_id', me.id).eq('read', false); return void show('notifications'); }
  });
  document.addEventListener('change', (e) => { if (e.target.id === 'lsCourse') show('lessons', e.target.value); });

  function openAssignment(id) {
    const a = S.assign.find((x) => x.id === id), s = S.subs[id]; const locked = s?.status === 'graded';
    const m = modal({ title: a.title, body: `<p class="muted" style="margin-bottom:16px">${esc(a.instructions)}</p><form id="asForm"><div class="field"><label for="asText">Your answer</label><textarea class="input" id="asText" ${locked ? 'disabled' : ''} maxlength="8000">${esc(s?.content || '')}</textarea></div><div class="field"><label for="asLink">Link to your work (optional)</label><input class="input" id="asLink" type="url" placeholder="https://" value="${esc(s?.link_url || '')}" ${locked ? 'disabled' : ''}></div><div class="field"><label for="asFile">Upload answer file (optional, up to 50 MB)</label><input class="input" id="asFile" type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,image/*,video/*" ${locked ? 'disabled' : ''}>${s?.file_path ? `<span class="hint">A file is already submitted. Selecting a replacement will replace it after save.</span>` : ''}</div></form>${locked ? `<div class="alert ok">Graded: ${s.score}/${a.max_score}. ${esc(s.feedback || '')}</div>` : ''}`, actions: locked ? '' : '<button class="btn btn-lime" id="asSave">Submit assignment</button>' });
    const existingFilePath = s?.file_path;
    if (existingFilePath) {
      supabase.storage.from('course-materials').createSignedUrl(existingFilePath, 3600).then(({ data }) => {
        if (data?.signedUrl) m.el.querySelector('#asForm').insertAdjacentHTML('beforeend', `<p class="hint"><a href="${esc(data.signedUrl)}" target="_blank" rel="noopener noreferrer">Open submitted file</a></p>`);
      });
    }
    m.el.querySelector('#asSave')?.addEventListener('click', async (ev) => {
      const content = m.el.querySelector('#asText').value.trim(), link = m.el.querySelector('#asLink').value.trim();
      const file = m.el.querySelector('#asFile').files[0];
      if (!content && !link && !file && !existingFilePath) return toast('Add an answer, link, or file first.', 'err');
      if (link && !/^https?:\/\//.test(link)) return toast('Links must start with http:// or https://', 'err');
      if (file && file.size > 50 * 1024 * 1024) return toast('Assignment file must be 50 MB or smaller.', 'err');
      setBusy(ev.currentTarget, true, 'Submitting');
      let filePath = existingFilePath || null;
      if (file) {
        filePath = `submissions/${me.id}/${id}/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
        const { error: uploadError } = await supabase.storage.from('course-materials').upload(filePath, file, { upsert: false, contentType: file.type });
        if (uploadError) { setBusy(ev.currentTarget, false); return toast(`Upload failed: ${uploadError.message}`, 'err'); }
      }
      const row = { content: content || null, link_url: link || null, file_path: filePath };
      const r = s ? await supabase.from('assignment_submissions').update({ ...row, submitted_at: new Date().toISOString() }).eq('id', s.id) : await supabase.from('assignment_submissions').insert({ ...row, assignment_id: id, user_id: me.id });
      if (r.error) {
        if (file) await supabase.storage.from('course-materials').remove([filePath]);
        setBusy(ev.currentTarget, false); return toast('Could not submit. Please try again.', 'err');
      }
      if (file && existingFilePath) await supabase.storage.from('course-materials').remove([existingFilePath]);
      toast('Assignment submitted', 'ok'); m.close(); refreshAll(); show('assignments');
    });
  }
  async function openExam(id) {
    const x = S.exams.find((y) => y.id === id);
    const { data: attempt, error } = await supabase.rpc('begin_exam', { p_exam: id });
    if (error || !attempt?.questions?.length) return toast(error?.message || 'This assessment has no questions yet.', 'err');
    const qs = attempt.questions;
    const expiresAt = new Date(attempt.expires_at).getTime();
    const m = modal({ title: x.title, wide: true, body: `<p class="muted" style="margin-bottom:8px">${esc(x.instructions || '')} Pass mark ${x.pass_mark}%.</p><p class="badge warn" id="examTimer" aria-live="polite"></p><form id="exForm">${qs.map((q, i) => `<fieldset class="q" style="border:1px solid var(--line)"><legend style="font-weight:700;padding:0 6px">${i + 1}. ${esc(q.question)}</legend>${q.question_type === 'short_answer' ? `<div class="field"><label for="q_${q.id}">Your answer</label><textarea class="input" id="q_${q.id}" name="q_${q.id}" maxlength="1200" rows="3"></textarea></div>` : arr(q.options).map((o, k) => `<label class="opt"><input type="radio" name="q_${q.id}" value="${k}"><span>${esc(o)}</span></label>`).join('')}</fieldset>`).join('')}</form><div id="exOut"></div>`, actions: '<button class="btn btn-lime" id="exSubmit">Submit assessment</button>' });
    const submitButton = m.el.querySelector('#exSubmit');
    let finished = false;
    const submitAttempt = async (automatic = false) => {
      if (finished) return;
      const answers = {};
      qs.forEach((q) => { if (q.question_type === 'short_answer') { const answer = m.el.querySelector(`textarea[name="q_${q.id}"]`)?.value.trim(); if (answer) answers[q.id] = answer; } else { const checked = m.el.querySelector(`input[name="q_${q.id}"]:checked`); if (checked) answers[q.id] = Number(checked.value); } });
      if (!automatic && Object.keys(answers).length < qs.length && !confirm('Some questions are unanswered. Submit anyway?')) return;
      finished = true;
      clearInterval(timer);
      setBusy(submitButton, true, 'Submitting');
      const { data, error: submitError } = await supabase.rpc('submit_exam_attempt', { p_attempt: attempt.attempt_id, p_answers: answers });
      setBusy(submitButton, false);
      if (submitError) { finished = false; return toast(submitError.message, 'err'); }
      m.el.querySelector('#exForm').hidden = true;
      submitButton.hidden = true;
      const detail = data.expired ? 'Time expired; unanswered questions were marked incorrect.' : data.passed ? 'Well done.' : `You need ${data.pass_mark}% to pass. You can retake this assessment.`;
      const explanations = Array.isArray(data.explanations) ? data.explanations : [];
      const explanationHTML = explanations.length ? `<section class="quiz-explanations"><h3>Review and explanations</h3>${explanations.map((item, index) => `<article><strong>${index + 1}. ${esc(item.question || 'Question')}</strong><p>${esc(item.explanation || 'No explanation was provided.')}</p><small>${esc(item.difficulty || 'intermediate')}</small></article>`).join('')}</section>` : '';
      m.el.querySelector('#exOut').innerHTML = `<div class="alert ${data.passed ? 'ok' : 'err'}"><strong>${data.passed ? 'Passed' : 'Not passed'}: ${data.score}%</strong><br>${detail}</div>${explanationHTML}`;
      refreshAll(); await loadEnrolls();
    };
    const updateTimer = () => {
      const seconds = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      const minutesText = String(Math.floor(seconds / 60)).padStart(2, '0');
      const secondsText = String(seconds % 60).padStart(2, '0');
      m.el.querySelector('#examTimer').textContent = `${minutesText}:${secondsText} remaining`;
      if (seconds === 0) submitAttempt(true);
    };
    const timer = setInterval(updateTimer, 1000);
    updateTimer();
    submitButton.addEventListener('click', () => submitAttempt(false));
  }
  function openCert(id) {
    const c = S.certs.find((x) => x.id === id);
    const url = `${location.origin}/certificate-verify.html?n=${encodeURIComponent(c.certificate_number)}`;
    const signature = /^https?:\/\//i.test(cfg.signature_url || '') ? `<img class="cert-signature" src="${esc(cfg.signature_url)}" alt="Signature of ${esc(cfg.signatory_name || 'authorised signatory')}">` : '';
    modal({ title: 'Certificate', wide: true, body: `<div class="cert"><div class="cert-in"><div><img src="assets/images/logo-mark.svg" width="54" height="54" alt="" style="margin:0 auto 8px"><h3>${esc(cfg.organisation || 'Courssins Technology Institute')}</h3><small>Certificate of Completion</small></div><div><small>This certifies that</small><div class="who">${esc(c.student_name)}</div><p style="margin-top:12px"><small>has successfully completed</small></p><h3>${esc(c.course_title)}</h3><p style="margin:8px 0"><strong>GPA: ${c.gpa == null ? 'pending' : Number(c.gpa).toFixed(1)}</strong>${c.award_title ? ` · ${esc(c.award_title)}` : ''}</p><small>Completed on ${fmtDate(c.completed_at, { day: 'numeric', month: 'long', year: 'numeric' })}</small></div><div style="width:100%"><div class="cert-sign"><div style="border:0;padding:0">${signature}<div style="border-top:1.5px solid var(--ink);padding-top:6px">${esc(cfg.signatory_name || 'Authorised signatory')}<br><small>${esc(cfg.signatory || 'Director of Studies')}</small></div></div><div>${esc(c.certificate_number)}<br><small>Certificate number</small></div></div><p style="margin-top:12px"><small>Verify at ${esc(url)}</small></p></div></div></div>`, actions: `<a class="btn btn-outline" href="${esc(url)}" target="_blank" rel="noopener">Open verification page</a><button class="btn btn-lime" onclick="window.print()">Print or save as PDF</button>` });
  }
  document.addEventListener('submit', async (e) => {
    if (e.target.id === 'studentAiForm' || e.target.id === 'studentAiDockForm') {
      e.preventDefault();
      const isDock = e.target.id === 'studentAiDockForm';
      const inputField = $(isDock ? 'studentAiDockInput' : 'studentAiInput');
      const input = inputField.value.trim();
      if (!input) return;
      const button = e.target.querySelector('button[type="submit"]'); setBusy(button, true, 'Thinking');
      try {
        const history = aiConversation.slice(-6).map((turn) => `${turn.role === 'user' ? 'Learner' : 'Assistant'}: ${turn.text}`).join('\n');
        const courses = await active();
        const progressContext = courses.map((course) => `${course.course.title}: ${S.prog[course.course_id]?.percent || 0}% course progress`).join('\n');
        const context = `My current Courssins learning progress:\n${progressContext}\n\nConversation:\n${history}`.slice(-5500);
        const response = await requestGroqAi({ action: 'student_chat', input, context });
        aiConversation.push({ role: 'user', text: input }, { role: 'assistant', text: String(response.result.answer || '').slice(0, 6000) });
        if (aiConversation.length > 12) aiConversation.splice(0, aiConversation.length - 12);
        inputField.value = '';
        renderAiTranscript();
        if (!isDock) await show('ai');
        setBusy(button, false);
      } catch (error) { setBusy(button, false); toast(error.message || 'The AI assistant is temporarily unavailable.', 'err'); }
      return;
    }
    if (e.target.id === 'cvForm') {
      e.preventDefault();
      const val = (id) => esc($(id).value.trim());
      const skills = $('cvSkills').value.split(/\n+/).map((item) => item.trim()).filter(Boolean).map((item) => `<li>${esc(item)}</li>`).join('');
      const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${val('cvName')} · CV</title><style>body{font:16px Arial,sans-serif;color:#17212b;max-width:800px;margin:40px auto;padding:0 24px;line-height:1.55}h1{border-bottom:3px solid #17212b;padding-bottom:12px}button{padding:10px 18px;background:#17212b;color:#fff;border:0;border-radius:8px}@media print{button{display:none}}</style></head><body><h1>${val('cvName')}</h1><p>${val('cvEmail')} · ${val('cvPhone')}</p><h2>${val('cvRole')}</h2><h3>Professional summary</h3><p>${val('cvSummary')}</p><h3>Skills</h3><ul>${skills || '<li>Details available on request</li>'}</ul><button onclick="window.print()">Print / save as PDF</button></body></html>`;
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' })); window.open(url, '_blank', 'noopener');
      return;
    }
    if (e.target.id === 'profForm') {
      e.preventDefault(); const btn = e.target.querySelector('button'); setBusy(btn, true, 'Saving');
      const upd = { full_name: $('pName').value.trim(), phone: $('pPhone').value.trim(), country: $('pCountry').value.trim() };
      if (upd.full_name.length < 2) { setBusy(btn, false); return toast('Enter your full name.', 'err'); }
      const { error } = await supabase.from('profiles').update(upd).eq('id', me.id); setBusy(btn, false);
      if (error) return toast('Could not save your profile.', 'err'); Object.assign(me, upd); $('whoami').textContent = me.full_name; toast('Profile saved', 'ok');
    }
    if (e.target.id === 'notificationPrefsForm') {
      e.preventDefault(); const btn = e.target.querySelector('button[type="submit"]'); setBusy(btn, true, 'Saving');
      const preferences = Object.fromEntries(['course_updates','assignment_updates','assessment_results','event_updates','general','email_updates'].map((key) => [key, e.target.elements[key].checked]));
      const { error } = await supabase.from('notification_preferences').upsert({ user_id: me.id, ...preferences, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
      setBusy(btn, false); if (error) return toast('Could not save notification preferences.', 'err'); toast('Notification preferences saved', 'ok');
    }
    if (e.target.id === 'pwForm') {
      e.preventDefault(); const pw = $('pw1').value; if (pw.length < 8) return toast('Use at least 8 characters.', 'err');
      const { error } = await supabase.auth.updateUser({ password: pw }); if (error) return toast(error.message, 'err'); $('pw1').value = ''; toast('Password updated', 'ok');
    }
  });
  // unread badge
  supabase.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('read', false).then(({ count }) => { const b = document.querySelector('[data-badge="notifications"]'); if (count) { b.hidden = false; b.textContent = count; } });
  route();
}
