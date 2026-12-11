import { supabase, configured, requireAuth, signOut } from './supabase.js';
import { getSettings } from './api.js';
import { esc, safeLink, money, fmtDate, icon, modal, toast, setBusy, empty, slugify, sanitizeHTML, sanitizeCSS, arr, videoEmbed } from './ui.js';
import { mountNotificationBell } from './messaging.js';
import { requestGroqAi } from './ai.js';

const $ = (id) => document.getElementById(id);
const ICONS = ['design', 'code', 'server', 'stack', 'ux', 'assist', 'pm', 'data', 'shield', 'heart', 'care'];
const T = 'tutor', A = 'admin', SU = 'super';   // minimum role that may see an entity (RLS still enforces everything server-side)
const boolCol = (v) => (v ? 'Yes' : 'No');

/* Each entity drives a list screen and an add/edit form. Field types: text textarea number select ref check lines json datetime image file */
const E = {
  students: { g: 'People', min: T, t: 'Students', table: 'profiles', ic: 'users', filter: (q) => q.eq('role', 'student'), order: ['created_at', false], create: false, edit: false, del: false,
    cols: [['full_name', 'Name'], ['email', 'Email'], ['interest', 'Programme'], ['created_at', 'Joined']],
    fields: [{ k: 'full_name', l: 'Full name', req: 1 }, { k: 'interest', l: 'Programme of interest' }] },
  tutor_applications: { g: 'People', min: A, t: 'Instructor applications', table: 'tutor_applications', ic: 'user', order: ['created_at', false], create: false, del: false, editLabel: 'Review application',
    cols: [['full_name', 'Name'], ['email', 'Email'], ['whatsapp', 'WhatsApp'], ['preferred_courses', 'Preferred areas'], ['status', 'Status'], ['created_at', 'Received']],
    fields: [{ k: 'full_name', l: 'Full name', ro: 1 }, { k: 'email', l: 'Email', ro: 1 }, { k: 'whatsapp', l: 'WhatsApp', ro: 1 }, { k: 'preferred_courses', l: 'Preferred courses and tech skills', type: 'lines', ro: 1 }, { k: 'qualifications', l: 'Qualifications and relevant experience', type: 'textarea', ro: 1 }, { k: 'status', l: 'Application status', type: 'select', opts: ['new', 'reviewing', 'shortlisted', 'accepted', 'declined'], req: 1 }, { k: 'created_at', l: 'Received', ro: 1 }] },
  users: { g: 'People', min: SU, t: 'Users', table: 'profiles', ic: 'users', order: ['created_at', false], create: false, del: false,
    cols: [['full_name', 'Name'], ['email', 'Email'], ['role', 'Role'], ['is_active', 'Active'], ['created_at', 'Joined']],
    fields: [{ k: 'full_name', l: 'Full name', ro: 1 }, { k: 'email', l: 'Email', ro: 1 }, { k: 'phone', l: 'Phone' }, { k: 'address', l: 'Address' }, { k: 'avatar_url', l: 'Profile photo', type: 'image' }, { k: 'role', l: 'Role', type: 'select', opts: ['student', 'tutor', 'event_manager', 'admin', 'super_admin'], req: 1, help: 'Event managers can only verify tickets for events assigned by an administrator.' }] },
  tutors: { g: 'People', min: A, t: 'Tutors', table: 'tutors', ic: 'user', order: ['sort_order', true], slugFrom: 'full_name',
    cols: [['full_name', 'Name'], ['email', 'Email'], ['specialization', 'Specialisation'], ['published', 'Published', boolCol]],
    fields: [{ k: 'full_name', l: 'Full name', req: 1 }, { k: 'slug', l: 'URL slug', help: 'Auto-generated from the name if left empty.' }, { k: 'title', l: 'Professional title' }, { k: 'specialization', l: 'Specialisation' }, { k: 'bio', l: 'Biography', type: 'textarea' }, { k: 'experience', l: 'Experience', type: 'textarea' },
      { k: 'qualifications', l: 'Qualifications (one per line)', type: 'lines' }, { k: 'expertise', l: 'Areas of expertise (one per line)', type: 'lines' },
      { k: 'image_url', l: 'Photograph', type: 'image' }, { k: 'user_id', l: 'Linked tutor login account', type: 'ref', ref: ['profiles', 'full_name'], refFilter: ['role', 'tutor'], opt: 1, help: 'Only accounts with the Tutor role can manage course content.' }, { k: 'published', l: 'Published', type: 'check', def: true }, { k: 'sort_order', l: 'Display order', type: 'number', def: 0 }] },
  courses: { g: 'Learning', min: A, t: 'Courses', table: 'courses', ic: 'book', order: ['sort_order', true], slugFrom: 'title',
    cols: [['title', 'Title'], ['category', 'Category'], ['duration', 'Duration'], ['price', 'Price', (v, r) => money(v, r.currency)], ['tutor_ids', 'Tutors'], ['published', 'Published', boolCol], ['is_active', 'Open for enrolment', boolCol]],
    fields: [{ k: 'title', l: 'Title', req: 1 }, { k: 'slug', l: 'URL slug' }, { k: 'category', l: 'Category' }, { k: 'icon', l: 'Icon', type: 'select', opts: ICONS }, { k: 'short_description', l: 'Short description', type: 'textarea' }, { k: 'description', l: 'Full description', type: 'textarea' }, { k: 'duration', l: 'Duration (e.g. 8 weeks)' }, { k: 'price', l: 'Price', type: 'number', def: 0, req: 1, help: 'Use 0 for a free course (unlocks immediately).' }, { k: 'currency', l: 'Currency', def: 'NGN' },
      { k: 'lessons_start_at', l: 'Lessons and materials start date', type: 'datetime', help: 'Students can see course outlines before this date. Lessons and materials unlock at this time.' }, { k: 'tutor_ids', l: 'Assigned tutors', type: 'refs', ref: ['tutors', 'full_name'], help: 'Select every tutor assigned to this course.' }, { k: 'image_url', l: 'Course image', type: 'image' }, { k: 'intro_video_url', l: 'Course introduction video (optional HTTPS, YouTube or Vimeo URL)' }, { k: 'why_important', l: 'Why this course is important', type: 'textarea' }, { k: 'career_paths', l: 'Career paths (one per line)', type: 'lines' }, { k: 'outcomes', l: 'Learning outcomes (one per line)', type: 'lines' }, { k: 'requirements', l: 'Requirements (one per line)', type: 'lines' }, { k: 'faqs', l: 'FAQs (JSON)', type: 'json', help: 'Example: [{"q":"Question?","a":"Answer."}]' },
      { k: 'assessment_info', l: 'Assessment information', type: 'textarea' }, { k: 'certificate_info', l: 'Certificate information', type: 'textarea' }, { k: 'featured', l: 'Show on homepage', type: 'check' }, { k: 'published', l: 'Published', type: 'check', def: true }, { k: 'is_active', l: 'Open for enrolment (uncheck to show Coming Soon)', type: 'check', def: true }, { k: 'sort_order', l: 'Display order', type: 'number', def: 0 }] },
  modules: { g: 'Learning', min: T, t: 'Course modules', table: 'course_modules', ic: 'stack', order: ['position', true],
    cols: [['course_id', 'Course'], ['position', '#'], ['title', 'Title']],
    fields: [{ k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1 }, { k: 'title', l: 'Title', req: 1 }, { k: 'summary', l: 'Summary', type: 'textarea' }, { k: 'topics', l: 'Topics (one per line)', type: 'lines' }, { k: 'learning_objectives', l: 'Learning objectives (one per line)', type: 'lines' }, { k: 'assessment_objectives', l: 'Assessment objectives (one per line)', type: 'lines' }, { k: 'assignment_prompt', l: 'Recommended assignment', type: 'textarea' }, { k: 'is_published', l: 'Published to students', type: 'check', def: true }, { k: 'position', l: 'Position', type: 'number', def: 1 }] },
  lessons: { g: 'Learning', min: T, t: 'Lessons', table: 'lessons', ic: 'play', order: ['position', true],
    cols: [['title', 'Title'], ['course_id', 'Course'], ['is_preview', 'Free preview', boolCol], ['position', '#']],
    fields: [{ k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1 }, { k: 'module_id', l: 'Module', type: 'ref', ref: ['course_modules', 'title'], opt: 1 }, { k: 'title', l: 'Title', req: 1 }, { k: 'content', l: 'Lesson notes', type: 'textarea' }, { k: 'video_topic', l: 'Recommended video topic' }, { k: 'materials', l: 'Learning materials (one per line)', type: 'lines' }, { k: 'video_url', l: 'Video URL (YouTube, Vimeo, or direct HTTPS link)' }, { k: 'video_path', l: 'Upload lesson video (optional)', type: 'privateFile', maxSize: 500 * 1024 * 1024 }, { k: 'duration_min', l: 'Duration (minutes)', type: 'number' }, { k: 'is_published', l: 'Published to students', type: 'check', def: true }, { k: 'is_preview', l: 'Free preview (visible without enrolling)', type: 'check' }, { k: 'position', l: 'Position', type: 'number', def: 1 }] },
  resources: { g: 'Learning', min: T, t: 'Course resources', table: 'course_resources', ic: 'file', order: ['created_at', false],
    cols: [['title', 'Title'], ['course_id', 'Course'], ['resource_type', 'Type'], ['published', 'Published', boolCol]],
    fields: [{ k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1 }, { k: 'module_id', l: 'Module (optional)', type: 'ref', ref: ['course_modules', 'title'], opt: 1 }, { k: 'title', l: 'Title', req: 1 }, { k: 'resource_type', l: 'Resource type', type: 'select', opts: ['video', 'pdf', 'note', 'assignment'], req: 1 }, { k: 'description', l: 'Description or instructions', type: 'textarea' }, { k: 'object_path', l: 'Private uploaded file', type: 'privateFile' }, { k: 'external_url', l: 'External video or file URL' }, { k: 'published', l: 'Visible to enrolled students', type: 'check', def: true }] },
  assignments: { g: 'Learning', min: T, t: 'Assignments', table: 'assignments', ic: 'file', order: ['position', true],
    cols: [['title', 'Title'], ['course_id', 'Course'], ['is_project', 'Project', boolCol], ['due_at', 'Submission deadline'], ['max_score', 'Max score']],
    fields: [{ k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1 }, { k: 'module_id', l: 'Module', type: 'ref', ref: ['course_modules', 'title'], opt: 1 }, { k: 'title', l: 'Title', req: 1 }, { k: 'instructions', l: 'Instructions', type: 'textarea' }, { k: 'submission_requirements', l: 'Submission requirements (one per line)', type: 'lines' }, { k: 'marking_rubric', l: 'Marking rubric (one per line)', type: 'lines' }, { k: 'attachment_url', l: 'Assignment file or website link' }, { k: 'is_project', l: 'Project (contributes to GPA)', type: 'check' }, { k: 'is_published', l: 'Published for enrolled learners', type: 'check', def: true }, { k: 'due_at', l: 'Submission deadline', type: 'datetime' }, { k: 'max_score', l: 'Maximum score', type: 'number', def: 100 }, { k: 'due_days', l: 'Days allowed (optional)', type: 'number' }, { k: 'position', l: 'Position', type: 'number', def: 1 }] },
  community: { g: 'Community', min: A, t: 'Community groups', table: 'community_groups', ic: 'users', order: ['sort_order', true],
    cols: [['title','Group'],['category','Category'],['platform','Platform'],['is_active','Active',boolCol],['sort_order','Order']],
    fields: [{k:'title',l:'Group name',req:1},{k:'description',l:'Description',type:'textarea'},{k:'category',l:'Category',def:'General'},{k:'platform',l:'Platform',type:'select',opts:['whatsapp','telegram'],req:1},{k:'invite_url',l:'Invitation URL (HTTPS)',req:1},{k:'image_url',l:'Image URL (optional)'},{k:'course_id',l:'Course restriction (blank for everyone)',type:'ref',ref:['courses','title'],opt:1},{k:'is_active',l:'Active',type:'check',def:true},{k:'sort_order',l:'Display order',type:'number',def:0}] },
  event_managers: { g: 'Events', min: SU, t: 'Event manager assignments', table: 'event_manager_assignments', ic: 'calendar', order: ['assigned_at', false], create: true, edit: false, del: true,
    cols: [['event_id','Event'],['user_id','Event manager'],['assigned_at','Assigned']],
    fields: [{k:'event_id',l:'Event',type:'ref',ref:['events','title'],req:1},{k:'user_id',l:'Event manager',type:'ref',ref:['profiles','full_name'],refFilter:[['role','event_manager'],['is_active',true]],req:1},{k:'assigned_by',l:'Assigned by',ro:1}] },
  reviews: { g: 'Content', min: A, t: 'Course reviews', table: 'course_reviews', ic: 'star', order: ['created_at', false],
    cols: [['name', 'Student'], ['course_id', 'Course'], ['rating', 'Rating'], ['approved', 'Homepage approved', boolCol], ['created_at', 'Date']],
    fields: [{ k: 'name', l: 'Student name', ro: 1 }, { k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], ro: 1 }, { k: 'rating', l: 'Rating', type: 'number', ro: 1 }, { k: 'comment', l: 'Review', type: 'textarea', ro: 1 }, { k: 'approved', l: 'Approved for public display', type: 'check' }] },
  testimonials: { g: 'Content', min: A, t: 'Testimonials', table: 'testimonials', ic: 'chat', order: ['sort_order', true], slugFrom: 'name',
    cols: [['name', 'Name'], ['programme', 'Programme'], ['published', 'Published', boolCol], ['sort_order', 'Order']],
    fields: [{ k: 'name', l: 'Name', req: 1 }, { k: 'quote', l: 'Testimonial', type: 'textarea', req: 1 }, { k: 'programme', l: 'Programme or course' }, { k: 'image_url', l: 'Photo', type: 'image' }, { k: 'published', l: 'Published', type: 'check', def: true }, { k: 'sort_order', l: 'Display order', type: 'number', def: 0 }] },
  submissions: { g: 'Learning', min: T, t: 'Submissions', table: 'assignment_submissions', ic: 'edit', order: ['submitted_at', false], create: false, editLabel: 'Grade',
    cols: [['assignment_id', 'Assignment'], ['user_id', 'Student'], ['file_path', 'Uploaded file'], ['status', 'Status'], ['score', 'Score'], ['submitted_at', 'Submitted']],
    before: (v) => ({ ...v, status: v.score !== null ? 'graded' : 'submitted', graded_at: v.score !== null ? new Date().toISOString() : null }),
    fields: [{ k: 'assignment_id', l: 'Assignment', type: 'ref', ref: ['assignments', 'title'], ro: 1 }, { k: 'user_id', l: 'Student', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }, { k: 'file_path', l: 'Uploaded file', type: 'privateAsset', ro: 1 }, { k: 'content', l: 'Answer', type: 'textarea', ro: 1 }, { k: 'link_url', l: 'Link', ro: 1 }, { k: 'score', l: 'Score', type: 'number' }, { k: 'feedback', l: 'Feedback', type: 'textarea' }] },
  grade_history: { g: 'Learning', min: T, t: 'Assignment grade history', table: 'assignment_grade_history', ic: 'chart', order: ['created_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['created_at','Changed'],['action','Change'],['assignment_id','Assignment'],['learner_id','Learner'],['old_score','Previous score'],['new_score','New score'],['maximum_score','Maximum']],
    fields: [{ k: 'created_at', l: 'Changed', ro: 1 }, { k: 'action', l: 'Change', ro: 1 }, { k: 'submission_id', l: 'Submission ID', ro: 1 }, { k: 'assignment_id', l: 'Assignment', type: 'ref', ref: ['assignments','title'], ro: 1 }, { k: 'learner_id', l: 'Learner', type: 'ref', ref: ['profiles','full_name'], ro: 1 }, { k: 'changed_by', l: 'Changed by', type: 'ref', ref: ['profiles','full_name'], ro: 1 }, { k: 'old_status', l: 'Previous status', ro: 1 }, { k: 'new_status', l: 'New status', ro: 1 }, { k: 'old_score', l: 'Previous score', type: 'number', ro: 1 }, { k: 'new_score', l: 'New score', type: 'number', ro: 1 }, { k: 'maximum_score', l: 'Maximum score', type: 'number', ro: 1 }, { k: 'old_feedback', l: 'Previous feedback', type: 'textarea', ro: 1 }, { k: 'new_feedback', l: 'New feedback', type: 'textarea', ro: 1 }] },
  ai_grading_reviews: { g: 'Learning', min: T, t: 'AI grading reviews', table: 'assignment_ai_reviews', ic: 'sparkle', order: ['created_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['created_at', 'Requested'], ['assignment_id', 'Assignment'], ['requested_by', 'Tutor'], ['suggested_score', 'Suggested score'], ['confidence', 'Confidence'], ['manual_review', 'Review required', boolCol], ['status', 'Tutor decision']],
    fields: [{ k: 'created_at', l: 'Requested', ro: 1 }, { k: 'assignment_id', l: 'Assignment', type: 'ref', ref: ['assignments', 'title'], ro: 1 }, { k: 'requested_by', l: 'Tutor', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }, { k: 'submission_id', l: 'Submission record', ro: 1 }, { k: 'suggested_score', l: 'Suggested score', type: 'number', ro: 1 }, { k: 'maximum_score', l: 'Maximum score', type: 'number', ro: 1 }, { k: 'rubric_snapshot', l: 'Rubric used', type: 'json', ro: 1 }, { k: 'grading_context_hash', l: 'Private input fingerprint', ro: 1 }, { k: 'feedback', l: 'Suggested feedback', type: 'textarea', ro: 1 }, { k: 'strengths', l: 'Strengths', type: 'json', ro: 1 }, { k: 'improvements', l: 'Areas to improve', type: 'json', ro: 1 }, { k: 'confidence', l: 'Confidence (0–1)', type: 'number', ro: 1 }, { k: 'manual_review', l: 'Manual review required', type: 'check', ro: 1 }, { k: 'status', l: 'Tutor decision', ro: 1 }, { k: 'reviewed_by', l: 'Reviewed by', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }, { k: 'reviewed_at', l: 'Reviewed at', ro: 1 }] },
  security_logs: { g: 'System management', min: A, t: 'Security overview and audit log', table: 'security_audit_log', ic: 'shield', order: ['created_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['created_at','Time'],['event_type','Security event'],['actor_id','Actor'],['subject_id','Affected user'],['entity','Record type']],
    fields: [{ k: 'created_at', l: 'Time', ro: 1 }, { k: 'event_type', l: 'Security event', ro: 1 }, { k: 'actor_id', l: 'Actor account', type: 'ref', ref: ['profiles','full_name'], ro: 1 }, { k: 'subject_id', l: 'Affected account', type: 'ref', ref: ['profiles','full_name'], ro: 1 }, { k: 'record_id', l: 'Record ID', ro: 1 }, { k: 'entity', l: 'Record type', ro: 1 }, { k: 'before_snapshot', l: 'Previous access settings', type: 'json', ro: 1 }, { k: 'after_snapshot', l: 'New access settings', type: 'json', ro: 1 }] },
  email_deliveries: { g: 'System management', min: A, t: 'Email delivery log', table: 'notification_email_outbox', ic: 'bell', order: ['created_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['recipient_email','Recipient'],['status','Status'],['attempts','Attempts'],['last_error_code','Last error'],['created_at','Queued'],['sent_at','Sent']],
    fields: [{ k: 'recipient_email', l: 'Recipient', ro: 1 }, { k: 'status', l: 'Status', ro: 1 }, { k: 'attempts', l: 'Attempts', type: 'number', ro: 1 }, { k: 'last_error_code', l: 'Last error code', ro: 1 }, { k: 'notification_id', l: 'Notification ID', ro: 1 }, { k: 'created_at', l: 'Queued', ro: 1 }, { k: 'updated_at', l: 'Updated', ro: 1 }, { k: 'sent_at', l: 'Sent', ro: 1 }] },
  policy_consents: { g: 'System management', min: SU, t: 'Policy acceptance records', table: 'user_policy_consents', ic: 'shield', order: ['accepted_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['user_id','Account'],['policy_slug','Policy'],['policy_version','Accepted version'],['acceptance_source','Signup method'],['accepted_at','Accepted at']],
    fields: [{ k: 'user_id', l: 'Account', type: 'ref', ref: ['profiles','full_name'], ro: 1 }, { k: 'policy_slug', l: 'Policy', ro: 1 }, { k: 'policy_version', l: 'Accepted version', ro: 1 }, { k: 'acceptance_source', l: 'Signup method', ro: 1 }, { k: 'accepted_at', l: 'Accepted at', ro: 1 }] },
  policy_versions: { g: 'System management', min: SU, t: 'Published policy versions', table: 'mandatory_policy_versions', ic: 'file', order: ['archived_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['policy_slug','Policy'],['title','Title'],['policy_version','Content version'],['archived_at','Archived at']],
    fields: [{ k: 'policy_slug', l: 'Policy', ro: 1 }, { k: 'title', l: 'Title', ro: 1 }, { k: 'policy_version', l: 'Content version', ro: 1 }, { k: 'archived_at', l: 'Archived at', ro: 1 }, { k: 'meta_title', l: 'Meta title', ro: 1 }, { k: 'meta_description', l: 'Meta description', ro: 1 }, { k: 'html', l: 'Policy text (HTML)', type: 'textarea', ro: 1 }, { k: 'css', l: 'Policy styles', type: 'textarea', ro: 1 }] },
  ticket_verification_logs: { g: 'Events', min: A, t: 'Ticket verification log', table: 'ticket_verification_logs', ic: 'shield', order: ['verified_at', false], create: false, edit: false, del: false, readonly: true,
    cols: [['verified_at','Time'],['event_id','Event'],['verification_status','Result'],['verified_by','Checked by']],
    fields: [{ k: 'verified_at', l: 'Time', ro: 1 }, { k: 'event_id', l: 'Event', type: 'ref', ref: ['events','title'], ro: 1 }, { k: 'ticket_id', l: 'Ticket record', ro: 1 }, { k: 'verification_status', l: 'Result', ro: 1 }, { k: 'verified_by', l: 'Checked by', type: 'ref', ref: ['profiles','full_name'], ro: 1 }] },
  exams: { g: 'Learning', min: T, t: 'Quizzes', table: 'exams', ic: 'quiz',
    cols: [['title', 'Title'], ['course_id', 'Course'], ['pass_mark', 'Pass mark'], ['published', 'Published', boolCol]],
    fields: [{ k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1 }, { k: 'module_id', l: 'Module (leave blank for final)', type: 'ref', ref: ['course_modules', 'title'], opt: 1 }, { k: 'is_final', l: 'Final course quiz', type: 'check', help: 'Final quizzes require 15 questions. Module quizzes require 7.' }, { k: 'title', l: 'Title', req: 1 }, { k: 'instructions', l: 'Instructions', type: 'textarea' }, { k: 'duration_min', l: 'Quiz timer (minutes)', type: 'number', def: 13, req: 1, help: 'Choose the time students have to complete this quiz.' }, { k: 'pass_mark', l: 'Pass mark (%)', type: 'number', def: 50 }, { k: 'published', l: 'Published', type: 'check', def: false }] },
  results: { g: 'Learning', min: T, t: 'Quiz results', table: 'exam_results', ic: 'chart', order: ['taken_at', false], create: false, edit: false,
    cols: [['exam_id', 'Quiz'], ['user_id', 'Student'], ['score', 'Score %'], ['passed', 'Passed', boolCol], ['taken_at', 'Taken']], fields: [{ k: 'exam_id', l: 'Quiz', type: 'ref', ref: ['exams', 'title'], ro: 1 }, { k: 'user_id', l: 'Student', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }] },
  enrollments: { g: 'Learning', min: A, t: 'Enrolments', table: 'enrollments', ic: 'users', order: ['enrolled_at', false],
    before: (v) => ({ ...v, activated_at: v.status === 'active' ? new Date().toISOString() : null }),
    cols: [['user_id', 'Student'], ['course_id', 'Course'], ['status', 'Status'], ['enrolled_at', 'Enrolled']],
    fields: [{ k: 'user_id', l: 'Student', type: 'ref', ref: ['profiles', 'full_name'], req: 1, lockEdit: 1 }, { k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1, lockEdit: 1 }, { k: 'status', l: 'Status', type: 'select', opts: ['pending', 'active', 'cancelled'], def: 'pending', help: 'Normally set to active automatically after verified payment. Set it by hand only for scholarships or confirmed offline payments.' }] },
  payments: { g: 'Money', min: A, t: 'Payments', table: 'payments', ic: 'card', order: ['created_at', false], create: false, del: false,
    confirmSave: (v) => (v.status === 'success' ? 'Marking this payment successful unlocks the course for the student. Continue only if you have confirmed the money was received.' : ''),
    cols: [['created_at', 'Date'], ['user_id', 'Student'], ['course_id', 'Course'], ['amount', 'Amount', (v, r) => money(v, r.currency)], ['reference', 'Reference'], ['status', 'Status']],
    fields: [{ k: 'reference', l: 'Reference', ro: 1 }, { k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], ro: 1 }, { k: 'user_id', l: 'Student', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }, { k: 'amount', l: 'Amount', type: 'number', ro: 1 }, { k: 'provider', l: 'Provider', ro: 1 }, { k: 'status', l: 'Status', type: 'select', opts: ['pending', 'success', 'failed', 'refunded'], req: 1 }] },
  certificates: { g: 'Learning', min: A, t: 'Certificates', table: 'certificates', ic: 'award', order: ['issued_at', false],
    before: (v) => ({ ...v, certificate_number: v.certificate_number || `CTI-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 8).toUpperCase()}` }),
    cols: [['certificate_number', 'Number'], ['student_name', 'Student'], ['course_title', 'Course'], ['gpa', 'GPA'], ['award_title', 'Award / class'], ['status', 'Status'], ['issued_at', 'Issued']],
    fields: [{ k: 'user_id', l: 'Student account', type: 'ref', ref: ['profiles', 'full_name'], req: 1, lockEdit: 1 }, { k: 'course_id', l: 'Course', type: 'ref', ref: ['courses', 'title'], req: 1, lockEdit: 1 }, { k: 'student_name', l: 'Name on certificate', req: 1 }, { k: 'course_title', l: 'Course title on certificate', req: 1 }, { k: 'certificate_number', l: 'Certificate number', help: 'Generated automatically if left empty.' }, { k: 'status', l: 'Status', type: 'select', opts: ['valid', 'revoked'], def: 'valid' }] },
  events: { g: 'Events', min: A, t: 'Events', table: 'events', ic: 'calendar', order: ['starts_at', false],
    cols: [['title', 'Title'], ['starts_at', 'Starts'], ['location', 'Location'], ['published', 'Published', boolCol]],
    fields: [{ k: 'title', l: 'Title', req: 1 }, { k: 'description', l: 'Description', type: 'textarea' }, { k: 'starts_at', l: 'Date and time', type: 'datetime' }, { k: 'location_type', l: 'Location format', type: 'select', opts: ['physical', 'virtual'], def: 'physical' }, { k: 'location', l: 'Venue or virtual meeting link' }, { k: 'url', l: 'Event details / booking link' }, { k: 'fee', l: 'Ticket fee (0 for free)', type: 'number', def: 0 }, { k: 'currency', l: 'Currency', def: 'NGN' }, { k: 'capacity', l: 'Ticket capacity (optional)', type: 'number' }, { k: 'image_url', l: 'Poster image', type: 'image' }, { k: 'published', l: 'Published', type: 'check', def: true }] },
  advertisements: { g: 'Marketing', min: A, t: 'Advertisements', table: 'advertisements', ic: 'sparkle', order: ['created_at', false],
    cols: [['title', 'Title'], ['category', 'Category'], ['active', 'Active', boolCol], ['starts_at', 'Starts'], ['ends_at', 'Ends']],
    fields: [{ k: 'title', l: 'Title', req: 1 }, { k: 'category', l: 'Ad category', type: 'select', opts: ['courses', 'events', 'services', 'general'], def: 'general', req: 1 }, { k: 'description', l: 'Description', type: 'textarea' }, { k: 'media_type', l: 'Media format', type: 'select', opts: ['image', 'video'], def: 'image' }, { k: 'media_url', l: 'Poster, flyer or video file', type: 'media', req: 1, help: 'Image or video up to 500 MB.' }, { k: 'button_text', l: 'Button label' }, { k: 'target_url', l: 'Destination URL' }, { k: 'active', l: 'Active', type: 'check' }, { k: 'starts_at', l: 'Starts', type: 'datetime' }, { k: 'ends_at', l: 'Ends', type: 'datetime' }] },
  library: { g: 'Content', min: A, t: 'Public library', table: 'library', ic: 'stack', order: ['created_at', false],
    cols: [['title', 'Title'], ['type', 'Type'], ['access', 'Access'], ['published', 'Published', boolCol]],
    fields: [{ k: 'title', l: 'Title', req: 1 }, { k: 'type', l: 'Type', type: 'select', opts: ['book', 'pdf', 'material', 'video', 'document'], def: 'book' }, { k: 'description', l: 'Description', type: 'textarea' }, { k: 'object_path', l: 'PDF book upload (private for paid items)', type: 'libraryFile' }, { k: 'url', l: 'External website URL (free items)', help: 'Paid books must be uploaded as a private PDF.' }, { k: 'preview_urls', l: 'First six page previews', type: 'json', def: [] }, { k: 'cover_url', l: 'Cover image', type: 'image' }, { k: 'course_id', l: 'Related course', type: 'ref', ref: ['courses', 'title'], opt: 1 }, { k: 'pricing', l: 'Price type', type: 'select', opts: ['free', 'paid'], def: 'free' }, { k: 'price', l: 'Amount (0 for free)', type: 'number', def: 0 }, { k: 'currency', l: 'Currency', def: 'NGN' }, { k: 'access', l: 'Visibility', type: 'select', opts: ['public', 'members'], def: 'public' }, { k: 'published', l: 'Published', type: 'check', def: true }] },
  event_tickets: { g: 'Events', min: A, t: 'Event tickets', table: 'event_tickets', ic: 'calendar', order: ['created_at', false], create: false, edit: false, del: false, cols: [['ticket_code', 'Verification code'], ['event_id', 'Event'], ['user_id', 'Attendee'], ['status', 'Status'], ['created_at', 'Booked']], fields: [{ k: 'ticket_code', l: 'Ticket code', ro: 1 }, { k: 'event_id', l: 'Event', type: 'ref', ref: ['events', 'title'], ro: 1 }, { k: 'user_id', l: 'Attendee', type: 'ref', ref: ['profiles', 'full_name'], ro: 1 }, { k: 'status', l: 'Status', ro: 1 }] },
  blog: { g: 'Content', min: A, t: 'Blog posts', table: 'blog_posts', ic: 'edit', order: ['published_at', false], slugFrom: 'title', preview: { html: 'content' },
    cols: [['title', 'Title'], ['category', 'Category'], ['author', 'Author'], ['published', 'Published', boolCol], ['published_at', 'Date']],
    fields: [{ k: 'title', l: 'Title', req: 1 }, { k: 'slug', l: 'URL slug' }, { k: 'excerpt', l: 'Short description', type: 'textarea' }, { k: 'content', l: 'Article body (HTML: p, h2, ul, img, a)', type: 'textarea', tall: 1 }, { k: 'category', l: 'Category' }, { k: 'author', l: 'Author' }, { k: 'image_url', l: 'Article image', type: 'image' }, { k: 'published_at', l: 'Publication date', type: 'datetime' }, { k: 'published', l: 'Published (untick to unpublish)', type: 'check' }] },
  pages: { g: 'System management', min: SU, t: 'Policies and legal pages', table: 'pages', ic: 'file', order: ['updated_at', false], slugFrom: 'title', preview: { html: 'html', css: 'css' },
    before: (v) => ({ ...v, updated_at: new Date().toISOString() }),
    cols: [['title', 'Title'], ['slug', 'Slug'], ['published', 'Published', boolCol], ['updated_at', 'Updated']],
    fields: [{ k: 'title', l: 'Page title', req: 1 }, { k: 'slug', l: 'Page slug (lowercase, hyphens)', req: 1, help: 'The page will live at page.html?slug=your-slug' }, { k: 'html', l: 'HTML content', type: 'textarea', tall: 1, help: 'Scripts, iframes, forms and inline event handlers are removed automatically. The Courssins header and footer are added around your page.' }, { k: 'css', l: 'Custom CSS (applies to this page only)', type: 'textarea' }, { k: 'image_url', l: 'Page image', type: 'image' }, { k: 'meta_title', l: 'Meta title' }, { k: 'meta_description', l: 'Meta description' }, { k: 'published', l: 'Published', type: 'check' }] },
  subscribers: { g: 'Marketing', min: A, t: 'Newsletter subscribers', table: 'newsletter_subscribers', ic: 'mail', order: ['created_at', false], create: false, edit: false, cols: [['email', 'Email'], ['created_at', 'Subscribed']], fields: [] },
  notifications: { g: 'Content', min: A, t: 'Notifications', table: 'notifications', ic: 'bell', order: ['created_at', false],
    cols: [['user_id', 'Student'], ['title', 'Title'], ['read', 'Read', boolCol], ['created_at', 'Sent']],
    fields: [{ k: 'user_id', l: 'Send to', type: 'ref', ref: ['profiles', 'full_name'], req: 1, lockEdit: 1 }, { k: 'title', l: 'Title', req: 1 }, { k: 'body', l: 'Message', type: 'textarea' }, { k: 'link', l: 'Link (e.g. dashboard.html#courses)' }] },
};
const SITE_SPEC = [
  { key: 'hero', title: 'Homepage hero', fields: [['label', 'Announcement label'], ['title', 'Headline'], ['text', 'Supporting paragraph', 'textarea'], ['primary_text', 'Primary button text'], ['secondary_text', 'Secondary button text']] },
  { key: 'stats', title: 'Statistics (four numbers)', rows: ['value', 'suffix', 'label'] },
  { key: 'talent', title: 'Talent Transformation section', json: 'cards', fields: [['title', 'Title'], ['text', 'Paragraph', 'textarea']] },
  { key: 'why', title: 'Why choose Courssins section', json: 'cards', fields: [['title', 'Title'], ['text', 'Paragraph', 'textarea']] },
  { key: 'membership', title: 'Membership section', fields: [['title', 'Heading'], ['text', 'Description', 'textarea']] },
  { key: 'site', title: 'Website settings and contact details', fields: [['name', 'Site name'], ['description', 'Footer description', 'textarea'], ['email', 'Contact email'], ['phone', 'Phone'], ['address', 'Address'], ['socials.facebook', 'Facebook URL'], ['socials.instagram', 'Instagram URL'], ['socials.x', 'X URL'], ['socials.linkedin', 'LinkedIn URL']] },
  { key: 'certificate', title: 'Certificate signature', fields: [['organisation', 'Organisation name'], ['signatory_name', 'Signatory name'], ['signatory', 'Signatory title'], ['signature_url', 'Signature image', 'image']] },
];

const rank = { tutor: 1, admin: 2, super_admin: 3 };
const need = { [T]: 1, [A]: 2, [SU]: 3 };
if (!configured) {
  $('panel').innerHTML = `<div class="panel"><h2>Connect Supabase to use the admin area</h2><p class="muted">Add your project URL and anon key in <code>assets/js/config.js</code>, then create your Super Admin (see README).</p><a class="btn btn-lime" style="margin-top:16px" href="index.html">Back to website</a></div>`;
} else {
  const me = await requireAuth(['tutor', 'admin', 'super_admin']);
  $('profileLink').href = me.role === T ? '#tutor-profile' : 'dashboard.html#settings';
  $('profileLink').setAttribute('aria-label', me.role === T ? 'Open tutor profile' : 'Open account settings');
  $('profileName').textContent = me.full_name || 'My account';
  $('profileAvatar').innerHTML = /^https:\/\//i.test(me.avatar_url || '')
    ? `<img src="${esc(me.avatar_url)}" alt="">`
    : icon('user', '', 18);
  const myRank = rank[me.role];
  const tutorManagedEntities = new Set(['modules', 'lessons', 'resources', 'assignments', 'submissions', 'grade_history', 'ai_grading_reviews', 'exams', 'results']);
  const allowed = Object.entries(E).filter(([key, e]) => myRank >= need[e.min] && !(me.role === A && tutorManagedEntities.has(key)));
  const groupTitles = { People: 'People management', Learning: 'Learning management', Community: 'Community', Content: 'Content management', Marketing: 'Marketing', Events: 'Event management', Money: 'Financial management' };
  const groupOrder = ['People', 'Learning', 'Community', 'Content', 'Events', 'Marketing', 'Money'];
  const navButton = (key, label, symbol) => `<button class="side-link" data-v="${key}" aria-label="${esc(label)}" title="${esc(label)}">${icon(symbol, '', 18)}<span class="side-link-label">${esc(label)}</span></button>`;
  const navAnchor = (href, label, symbol) => `<a class="side-link" href="${href}" aria-label="${esc(label)}" title="${esc(label)}">${icon(symbol, '', 18)}<span class="side-link-label">${esc(label)}</span></a>`;
  const links = ['<div class="side-label">Overview</div>', navButton('dash', 'Dashboard', 'grid')];
  groupOrder.filter((group) => allowed.some(([, entity]) => entity.g === group)).forEach((group) => {
    links.push(`<div class="side-label">${groupTitles[group]}</div>`);
    if (group === 'Learning' && (me.role === T || myRank >= 3)) links.push(navButton('builder', 'Course builder', 'stack'));
    allowed.filter(([key, entity]) => entity.g === group && key !== 'modules').forEach(([key, entity]) => links.push(navButton(key, entity.t, entity.ic)));
    if (group === 'People' && myRank >= 3) links.push(navButton('roles', 'Roles and permissions', 'shield'));
    if (group === 'People' && me.role === T) links.push(navButton('tutor-profile', 'My tutor profile', 'user'));
    if (group === 'Learning' && myRank >= 2) links.push(navAnchor('certificate-verify.html', 'Certificate verification', 'award'));
    if (group === 'Events' && myRank >= 2) links.push(navAnchor('event-manager.html', 'Ticket verification', 'calendar'));
  });
  if (me.role === T) links.push('<div class="side-label">Community</div>', navButton('community-view', 'Community groups', 'users'));
  if (myRank >= 2) {
    links.push('<div class="side-label">System management</div>');
    allowed.filter(([, entity]) => entity.g === 'System management').forEach(([key, entity]) => links.push(navButton(key, entity.t, entity.ic)));
    links.push(navButton('analytics', 'System analytics', 'chart'), navButton('ai-config', 'AI configuration', 'sparkle'), navButton('ai-usage', 'AI usage monitoring', 'chart'));
    links.push(navButton('homepage-videos', 'Homepage videos', 'video'));
    if (myRank >= 3) links.push(navButton('site', 'Platform settings', 'settings'));
  }
  links.push('<div class="side-label">Account</div>', navButton('my-notifications', 'My notifications', 'bell'));
  $('sideNav').innerHTML = links.join('');
  $('signOutBtn').addEventListener('click', signOut);
  const side = $('sidebar'), scrim = $('scrim'), appShell = document.querySelector('.app'), menuButton = $('menuBtn');
  const toggle = (open) => {
    side.classList.toggle('open', open);
    scrim.classList.toggle('open', open);
    if (matchMedia('(max-width: 960px)').matches) menuButton.setAttribute('aria-expanded', String(open));
  };
  menuButton.addEventListener('click', () => {
    if (matchMedia('(max-width: 960px)').matches) {
      toggle(!side.classList.contains('open'));
      return;
    }
    const collapsed = appShell.classList.toggle('sidebar-collapsed');
    menuButton.setAttribute('aria-expanded', String(!collapsed));
    menuButton.setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
  });
  scrim.addEventListener('click', () => toggle(false));
  if (matchMedia('(max-width: 960px)').matches) menuButton.setAttribute('aria-expanded', 'false');

  const refCache = {};
  let activeAdminView = 'dash';
  mountNotificationBell({ supabase, me });
  let adminOverviewRefresh = null;
  let staffNotificationFilter = 'all';
  let analyticsRangeDays = 30;
  let analyticsRoleFilter = 'all';
  let analyticsStatusFilter = 'all';
  let analyticsSearchTerm = '';
  let builderCourseId = null;
  const tutorChatByCourse = new Map();
  let assignedCourseIdsCache;
  async function assignedCourseIds() {
    if (assignedCourseIdsCache) return assignedCourseIdsCache;
    const { data: tutorRows } = await supabase.from('tutors').select('id').eq('user_id', me.id);
    const tutorIds = (tutorRows || []).map((tutor) => tutor.id);
    if (!tutorIds.length) return (assignedCourseIdsCache = []);
    const { data: assignments } = await supabase.from('course_tutors').select('course_id').in('tutor_id', tutorIds);
    return (assignedCourseIdsCache = [...new Set((assignments || []).map((assignment) => assignment.course_id))]);
  }
  async function refMap(table, label, filter) {
    const filters = Array.isArray(filter?.[0]) ? filter : filter ? [filter] : [];
    const key = `${table}.${label}.${JSON.stringify(filters)}`; if (refCache[key]) return refCache[key];
    if (table === 'profiles' && me.role === 'tutor') {
      const { data: students } = await supabase.rpc('get_my_course_students');
      return (refCache[key] = Object.fromEntries((students || []).map((student) => [student.student_id, student.full_name || '(unnamed)'])));
    }
    if (table === 'courses' && me.role === 'tutor') {
      const courseIds = await assignedCourseIds();
      if (!courseIds.length) return (refCache[key] = {});
      const { data: courses } = await supabase.from('courses').select(`id,${label}`).in('id', courseIds).limit(1000);
      return (refCache[key] = Object.fromEntries((courses || []).map((course) => [course.id, course[label] || '(unnamed)'])));
    }
    let query = supabase.from(table).select(`id,${label}`).limit(1000);
    filters.forEach(([column, value]) => { query = query.eq(column, value); });
    if (me.role === 'tutor' && ['course_modules', 'lessons', 'assignments', 'exams'].includes(table)) {
      const courseIds = await assignedCourseIds();
      if (!courseIds.length) return (refCache[key] = {});
      query = query.in('course_id', courseIds);
    }
    const { data } = await query;
    return (refCache[key] = Object.fromEntries((data || []).map((r) => [r.id, r[label] || '(unnamed)'])));
  }
  const fmt = (col, row, maps) => {
    const [k, , f] = col; const v = row[k]; const fld = maps.fields[k];
    if (f) return esc(f(v, row));
    if (fld?.type === 'ref') return esc(maps.refs[k]?.[v] || '');
    if (fld?.type === 'refs') return esc((v || []).map((id) => maps.refs[k]?.[id]).filter(Boolean).join(', '));
    if (fld?.type === 'privateAsset') return v ? 'Attached' : '';
    if (v === null || v === undefined) return '';
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (Array.isArray(v)) return esc(v.join(', '));
    if (/_at$/.test(k)) return fmtDate(v);
    return esc(v);
  };
  const csv = (rows, cols) => { const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`; const b = new Blob([[cols.map((c) => q(c[1])).join(','), ...rows.map((r) => cols.map((c) => q(r[c[0]])).join(','))].join('\n')], { type: 'text/csv' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'export.csv'; a.click(); };

  async function accountAction(action, userId, isActive, email) {
    let body = { action, user_id: userId, is_active: isActive };
    if (action === 'delete_account') {
      if (!confirm(`Permanently delete ${email}? Existing profile-linked learning records may also be removed.`)) return;
      const confirmEmail = prompt(`Type ${email} to confirm permanent deletion.`);
      if (confirmEmail?.trim().toLowerCase() !== email?.trim().toLowerCase()) return toast('The confirmation email did not match.', 'err');
      body.confirm_email = confirmEmail;
    } else {
      const message = action === 'reset_password' ? 'Send a password reset email to this account?' : `${isActive ? 'Reactivate' : 'Disable'} this account?`;
      if (!confirm(message)) return;
    }
    const { data, error } = await supabase.functions.invoke('admin-users', { body });
    if (error || data?.error) return toast('Account action failed. Please try again.', 'err');
    toast(data?.message || 'Account updated', 'ok');
    list('users');
  }

  function inviteAccount(forcedRole = null, returnView = 'users') {
    const roleField = forcedRole
      ? `<input type="hidden" id="inviteRole" value="${esc(forcedRole)}">`
      : '<div class="field"><label for="inviteRole">Role</label><select class="input" id="inviteRole"><option value="tutor">Tutor</option><option value="admin">Admin</option></select></div>';
    const m = modal({ title: forcedRole === 'tutor' ? 'Invite tutor account' : 'Invite account', body: `<form id="inviteUserForm" novalidate>
      <div class="field"><label for="inviteName">Full name</label><input class="input" id="inviteName" autocomplete="name" required></div>
      <div class="field"><label for="inviteEmail">Email</label><input class="input" id="inviteEmail" type="email" autocomplete="email" required></div>
      ${roleField}
      <p class="hint">They will receive a secure invitation link to set their password. Tutor invitations also create an unpublished Tutor profile for you to review and publish.</p>
      </form>`, actions: '<button class="btn btn-lime" id="sendInvite" type="button">Send invitation</button>' });
    m.el.querySelector('#sendInvite').addEventListener('click', async (event) => {
      const full_name = m.el.querySelector('#inviteName').value.trim();
      const email = m.el.querySelector('#inviteEmail').value.trim();
      const role = m.el.querySelector('#inviteRole').value;
      if (full_name.length < 3 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Enter a name and valid email address.', 'err');
      setBusy(event.currentTarget, true, 'Sending invitation');
      const { data, error } = await supabase.functions.invoke('admin-users', { body: { action: 'invite', full_name, email, role } });
      setBusy(event.currentTarget, false);
      if (error || data?.error) return toast('Invitation failed. Please try again.', 'err');
      toast(data?.message || 'Invitation sent', 'ok');
      m.close();
      list(returnView);
    });
  }

  async function list(key) {
    const e = E[key]; $('panel').innerHTML = '<div class="card skeleton" style="min-height:260px"></div>';
    let data, error;
    if (key === 'students' && me.role === T) {
      const result = await supabase.rpc('get_my_course_students');
      error = result.error;
      data = (result.data || []).map((student) => ({ ...student, id: student.student_id, created_at: student.joined_at }));
    } else {
      let q = supabase.from(e.table).select('*').order(e.order[0], { ascending: e.order[1] }).limit(500); if (e.filter) q = e.filter(q);
      if (me.role === T && ['modules', 'lessons', 'resources', 'assignments', 'exams', 'results'].includes(key)) {
        const courseIds = await assignedCourseIds();
        if (key === 'questions') {
          const { data: ownedExams, error: examError } = await supabase.from('exams').select('id').in('course_id', courseIds.length ? courseIds : ['00000000-0000-0000-0000-000000000000']);
          if (examError) { $('panel').innerHTML = empty('Could not load quizzes', examError.message); return; }
          q = q.in('exam_id', (ownedExams || []).map((exam) => exam.id).length ? (ownedExams || []).map((exam) => exam.id) : ['00000000-0000-0000-0000-000000000000']);
        } else q = courseIds.length ? q.in('course_id', courseIds) : q.eq('course_id', '00000000-0000-0000-0000-000000000000');
      }
      const result = await q; data = result.data; error = result.error;
    }
    if (error) { $('panel').innerHTML = empty('Could not load', error.message); return; }
    if (key === 'courses' && data.length) {
      const { data: assignments, error: assignmentError } = await supabase.from('course_tutors').select('course_id,tutor_id').in('course_id', data.map((course) => course.id));
      if (assignmentError) { $('panel').innerHTML = empty('Could not load tutor assignments', assignmentError.message); return; }
      const byCourse = new Map();
      (assignments || []).forEach(({ course_id, tutor_id }) => byCourse.set(course_id, [...(byCourse.get(course_id) || []), tutor_id]));
      data.forEach((course) => { course.tutor_ids = byCourse.get(course.id) || []; });
    }
    const fields = Object.fromEntries([...e.fields, ...e.cols.map(([k]) => ({ k }))].map((f) => [f.k, f]));
    const refs = {}; await Promise.all(e.fields.filter((f) => ['ref', 'refs'].includes(f.type)).map(async (f) => { refs[f.k] = await refMap(...f.ref, f.refFilter); }));
    const maps = { fields, refs };
    const canAdd = e.create !== false, canEdit = e.edit !== false, canDel = e.del !== false && (e.min !== T || true);
    $('panel').innerHTML = `<div class="tools"><div class="search grow" style="margin:0;max-width:340px">${icon('search', '', 18)}<input class="input" id="rowSearch" type="search" placeholder="Search ${e.t.toLowerCase()}" aria-label="Search"></div><span class="grow"></span><button class="btn btn-ghost btn-sm" id="csvBtn">${icon('download', '', 16)}Export CSV</button>${key === 'tutors' ? `<button class="btn btn-outline btn-sm" id="inviteTutorBtn">${icon('plus', '', 16)}Invite tutor account</button>` : ''}${key === 'users' ? `<button class="btn btn-lime btn-sm" id="addBtn">${icon('plus', '', 16)}Invite account</button>` : canAdd ? `<button class="btn btn-lime btn-sm" id="addBtn">${icon('plus', '', 16)}${key === 'tutors' ? 'Add tutor profile' : 'Add new'}</button>` : ''}</div>
    <div class="table-wrap"><table class="data"><thead><tr>${e.cols.map((c) => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody id="rows"></tbody></table></div><p class="hint" style="margin-top:10px">${data.length} record${data.length === 1 ? '' : 's'}</p>`;
    const body = $('rows');
    const draw = (rows) => { body.innerHTML = rows.map((r) => {
      const accountActions = key === 'users' && ['tutor', 'admin'].includes(r.role) ? `<button class="btn btn-ghost btn-sm" data-account-action="reset_password" data-user-id="${esc(r.id)}" data-user-email="${esc(r.email)}">Reset password</button><button class="btn btn-ghost btn-sm" data-account-action="set_active" data-active="${!r.is_active}" data-user-id="${esc(r.id)}" data-user-email="${esc(r.email)}">${r.is_active ? 'Disable' : 'Reactivate'}</button><button class="btn btn-danger btn-sm" data-account-action="delete_account" data-user-id="${esc(r.id)}" data-user-email="${esc(r.email)}">Delete</button>` : '';
      return `<tr data-id="${r.id}">${e.cols.map((c) => `<td>${fmt(c, r, maps)}</td>`).join('')}<td style="text-align:right;white-space:nowrap">${accountActions} ${canEdit || e.readonly ? `<button class="btn btn-ghost btn-sm" data-edit="${r.id}">${e.readonly ? 'View' : e.editLabel || 'Edit'}</button>` : ''} ${canDel && e.del !== false ? `<button class="btn btn-danger btn-sm" data-del="${r.id}" aria-label="Delete">${icon('trash', '', 16)}</button>` : ''}</td></tr>`;
    }).join('') || `<tr><td colspan="${e.cols.length + 1}"><div style="padding:28px;text-align:center" class="muted">Nothing here yet.</div></td></tr>`; };
    draw(data);
    $('rowSearch').addEventListener('input', (ev) => { const s = ev.target.value.toLowerCase(); draw(data.filter((r) => JSON.stringify(r).toLowerCase().includes(s))); });
    $('csvBtn').addEventListener('click', () => csv(data.map((r) => Object.fromEntries(e.cols.map((c) => [c[0], maps.fields[c[0]]?.type === 'ref' ? refs[c[0]]?.[r[c[0]]] : maps.fields[c[0]]?.type === 'refs' ? (r[c[0]] || []).map((id) => refs[c[0]]?.[id]).filter(Boolean).join(', ') : r[c[0]]]))), e.cols));
    $('addBtn')?.addEventListener('click', () => key === 'users' ? inviteAccount() : form(key, null));
    $('inviteTutorBtn')?.addEventListener('click', () => inviteAccount('tutor', 'tutors'));
    body.onclick = async (ev) => {
      const ed = ev.target.closest('[data-edit]'), dl = ev.target.closest('[data-del]');
      const action = ev.target.closest('[data-account-action]');
      if (action) return accountAction(action.dataset.accountAction, action.dataset.userId, action.dataset.active === 'true', action.dataset.userEmail);
      if (ed) form(key, data.find((r) => r.id === ed.dataset.edit));
      if (dl && key === 'resources' && confirm('Delete this resource and its private file? This cannot be undone.')) {
        const resource = data.find((item) => item.id === dl.dataset.del);
        const { error: deleteError } = await supabase.from(e.table).delete().eq('id', dl.dataset.del);
        if (deleteError) return toast(deleteError.message, 'err');
        if (resource?.object_path) {
          const { error: storageError } = await supabase.storage.from('course-materials').remove([resource.object_path]);
          if (storageError) { toast('Resource deleted, but private-file cleanup failed.', 'err'); return list(key); }
        }
        toast('Resource deleted', 'ok');
        return list(key);
      }
      if (dl && confirm('Delete this record permanently? This cannot be undone.')) { const { error: er } = await supabase.from(e.table).delete().eq('id', dl.dataset.del); if (er) return toast(er.message, 'err'); toast('Deleted', 'ok'); list(key); }
    };
  }

  const toLocal = (d) => (d ? new Date(new Date(d).getTime() - new Date(d).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  async function form(key, row, onSaved = null) {
    const e = E[key]; const editing = !!row;
    const refOpts = {}; await Promise.all(e.fields.filter((f) => ['ref', 'refs'].includes(f.type)).map(async (f) => { refOpts[f.k] = await refMap(...f.ref, f.refFilter); }));
    const html = e.fields.map((f) => {
      const id = `f_${f.k}`; let v = row ? row[f.k] : f.def; const ro = e.readonly || f.ro || (editing && f.lockEdit);
      const help = f.help ? `<span class="hint">${esc(f.help)}</span>` : ''; const dis = ro ? 'disabled' : '';
      if (f.type === 'refs') {
        const selected = new Set(Array.isArray(v) ? v : []);
        const options = Object.entries(refOpts[f.k]).map(([id, label]) => `<option value="${id}" ${selected.has(id) ? 'selected' : ''}>${esc(label)}</option>`).join('');
        return `<div class="field"><label for="${id}">${esc(f.l)}</label><select class="input" id="${id}" multiple size="${Math.min(8, Math.max(3, Object.keys(refOpts[f.k]).length))}" ${dis}>${options}</select>${help}</div>`;
      }
      if (f.type === 'privateFile') {
        return `<div class="field"><label for="${id}">${esc(f.l)}</label><div style="display:flex;gap:8px"><input class="input" id="${id}" type="text" value="${esc(v ?? '')}" readonly><label class="btn btn-ghost" style="flex:none;height:54px">${icon('upload', '', 18)}Upload<input type="file" hidden data-private-up="${id}" accept="${f.k === 'video_path' ? 'video/*' : 'video/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt'}"></label></div><span class="hint">Private to enrolled students and assigned tutors. Maximum file size: ${f.maxSize ? '500 MB' : '50 MB'}.</span></div>`;
      }
      if (f.type === 'libraryFile') return `<div class="field"><label for="${id}">${esc(f.l)}</label><div style="display:flex;gap:8px"><input class="input" id="${id}" value="${esc(v || '')}" readonly><label class="btn btn-ghost" style="flex:none;height:54px">${icon('upload', '', 18)}Upload PDF<input type="file" hidden data-library-up="${id}" accept="application/pdf,.pdf"></label></div><span class="hint">Uploads use private storage. The first six preview pages are generated as small public images.</span></div>`;
      if (f.type === 'privateAsset') return `<div class="field"><label for="${id}">${esc(f.l)}</label><div style="display:flex;gap:8px"><input class="input" id="${id}" value="${esc(v || '')}" readonly><button class="btn btn-ghost" type="button" data-private-download="${id}" ${v ? '' : 'disabled'}>${icon('download', '', 16)}Download securely</button></div></div>`;
      let ctl;
      if (f.type === 'textarea' || f.type === 'lines' || f.type === 'json') {
        if (f.type === 'lines') v = arr(v).join('\n'); if (f.type === 'json') v = v == null ? '' : JSON.stringify(v, null, 2);
        ctl = `<textarea class="input" id="${id}" ${dis} style="${f.tall ? 'min-height:280px' : ''};${f.type === 'json' ? 'font-family:monospace;font-size:.85rem' : ''}">${esc(v ?? '')}</textarea>`;
      } else if (f.type === 'select') ctl = `<select class="input" id="${id}" ${dis}>${f.opts.map((o) => `<option ${o === (v ?? f.opts[0]) ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
      else if (f.type === 'ref') ctl = `<select class="input" id="${id}" ${dis}>${f.opt || !editing ? '<option value="">' + (f.opt ? 'None' : 'Select') + '</option>' : ''}${Object.entries(refOpts[f.k]).map(([i, l]) => `<option value="${i}" ${i === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      else if (f.type === 'check') return `<label class="check" style="margin-bottom:18px"><input type="checkbox" id="${id}" ${v ? 'checked' : ''} ${dis}> ${esc(f.l)}</label>`;
      else if (f.type === 'datetime') ctl = `<input class="input" id="${id}" type="datetime-local" value="${toLocal(v || (f.k === 'published_at' && !editing ? new Date() : ''))}" ${dis}>`;
      else if (f.type === 'number') ctl = `<input class="input" id="${id}" type="number" step="any" value="${v == null ? '' : (f.off ? Number(v) + 1 : v)}" ${dis}>`;
      else if (f.type === 'image' || f.type === 'file' || f.type === 'media') ctl = `<div style="display:flex;gap:8px"><input class="input" id="${id}" type="text" value="${esc(v ?? '')}" placeholder="https://… or upload" ${dis}><label class="btn btn-ghost" style="flex:none;height:54px">${icon('upload', '', 18)}Upload<input type="file" hidden data-up="${id}" accept="${f.type === 'image' ? 'image/*' : f.type === 'media' ? 'image/*,video/*' : '.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt,video/mp4,video/webm,image/*'}"></label></div>`;
      else ctl = `<input class="input" id="${id}" type="text" value="${esc(v ?? '')}" ${dis}>`;
      return `<div class="field"><label for="${id}">${esc(f.l)}${f.req ? ' *' : ''}</label>${ctl}${help}</div>`;
    }).join('');
    const prev = e.preview ? `<button class="btn btn-ghost" id="prevBtn" type="button">Preview</button>` : '';
    const canSuggestGrade = key === 'submissions' && editing && row.status !== 'graded' && String(row.content || '').trim() && ['tutor','admin','super_admin'].includes(me.role);
    const m = modal({ title: `${editing ? (e.readonly ? 'View' : 'Edit') : 'Add'} ${e.t.toLowerCase().replace(/s$/, '')}`, wide: true, body: `<form id="entForm" novalidate>${html}</form>${canSuggestGrade ? '<section class="assignment-guidance" id="aiGradeProposal" aria-live="polite" hidden></section>' : ''}`, actions: e.readonly ? '' : `${prev}${canSuggestGrade ? '<button class="btn btn-outline" id="aiGradeBtn" type="button">Suggest grade with Groq</button>' : ''}<button class="btn btn-lime" id="saveBtn" type="button">Save</button>` });
    m.el.querySelector('#aiGradeBtn')?.addEventListener('click', async (event) => {
      if (!confirm('Send this text answer, assignment instructions, and marking rubric to the AI service for a tutor-only grading suggestion? The suggestion will not change the learner’s grade until you review and save it.')) return;
      const button = event.currentTarget; setBusy(button, true, 'Reviewing');
      try {
        const { data: assignment, error: assignmentError } = await supabase.from('assignments').select('course_id,max_score,is_project').eq('id', row.assignment_id).maybeSingle();
        if (assignmentError || !assignment) throw new Error('Could not verify the assignment and its maximum score.');
        if (assignment.is_project) throw new Error('Projects require tutor review and manual grading.');
        const response = await requestGroqAi({ action:'assignment_grade', course_id:assignment.course_id, assignment_id:row.assignment_id, submission_id:row.id, input:'Suggest a score from the approved rubric. State what the learner did well, what needs improvement, and whether a tutor must review the suggestion.' });
        const result = response.result || {};
        if (!response.review_id) throw new Error('The suggestion could not be recorded for tutor review. Please grade manually.');
        const score = Number(result.score), maxScore = Number(assignment.max_score);
        if (!Number.isFinite(score) || score < 0 || score > maxScore || !Number.isFinite(Number(result.confidence))) throw new Error('The grading suggestion did not pass validation. Please grade manually.');
        const strengths = Array.isArray(result.strengths) ? result.strengths : [];
        const improvements = Array.isArray(result.improvements) ? result.improvements : [];
        const requiresReview = result.manual_review === true || Number(result.confidence) < .8;
        m.el.dataset.aiReviewId = response.review_id;
        m.el.querySelector('#f_score').value = String(score);
        m.el.querySelector('#f_feedback').value = [String(result.feedback || '').trim(), strengths.length ? `Strengths: ${strengths.join('; ')}` : '', improvements.length ? `Areas to improve: ${improvements.join('; ')}` : ''].filter(Boolean).join('\n\n');
        const proposal = m.el.querySelector('#aiGradeProposal');
        proposal.hidden = false;
        proposal.innerHTML = `<strong>${requiresReview ? 'Tutor review required' : 'Tutor approval required'}</strong><p>AI suggests ${score} / ${maxScore} (${Math.round(Number(result.confidence) * 100)}% confidence). The suggestion has filled in the editable grade fields; inspect the learner’s work and click Save only when you approve it.</p>${requiresReview ? '<p class="badge warn">Review flag: confidence is low or the response is ambiguous.</p>' : ''}`;
      } catch (error) { toast(error.message || 'Could not get a grading suggestion. Grade manually.', 'err'); }
      finally { setBusy(button, false); }
    });
    m.el.querySelectorAll('[data-up]').forEach((inp) => inp.addEventListener('change', async () => {
      const f = inp.files[0]; if (!f) return; const mediaField = E[key]?.fields.find((field) => `f_${field.k}` === inp.dataset.up)?.type === 'media'; if (f.size > (mediaField ? 500 : 25) * 1024 * 1024) return toast(mediaField ? 'Ad media must be 500 MB or smaller.' : 'File is larger than 25 MB.', 'err');
      const path = `${key}/${Date.now()}-${f.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      toast('Uploading…'); const { error } = await supabase.storage.from('media').upload(path, f, { upsert: false, contentType: f.type });
      if (error) return toast(`Upload failed: ${error.message}`, 'err');
      m.el.querySelector(`#${inp.dataset.up}`).value = supabase.storage.from('media').getPublicUrl(path).data.publicUrl; toast('Uploaded', 'ok');
    }));
    m.el.querySelectorAll('[data-library-up]').forEach((input) => input.addEventListener('change', async () => {
      const file = input.files[0]; if (!file) return;
      if (file.type !== 'application/pdf' || file.size > 100 * 1024 * 1024) return toast('Choose a PDF up to 100 MB.', 'err');
      const path = `books/${crypto.randomUUID()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      toast('Uploading private PDF…'); const { error: uploadError } = await supabase.storage.from('library-files').upload(path, file, { contentType: 'application/pdf' });
      if (uploadError) return toast(uploadError.message, 'err');
      m.el.querySelector(`#${input.dataset.libraryUp}`).value = path;
      try {
        const pdfjs = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs';
        const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; const previews = [];
        for (let pageNo = 1; pageNo <= Math.min(6, pdf.numPages); pageNo += 1) {
          const page = await pdf.getPage(pageNo), viewport = page.getViewport({ scale: Math.min(1, 1000 / page.getViewport({ scale: 1 }).width) }); const canvas = document.createElement('canvas'); canvas.width = viewport.width; canvas.height = viewport.height; await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', .78)); const previewPath = `library-previews/${crypto.randomUUID()}-${pageNo}.jpg`; const { error } = await supabase.storage.from('media').upload(previewPath, blob, { contentType: 'image/jpeg' }); if (error) throw error; previews.push(supabase.storage.from('media').getPublicUrl(previewPath).data.publicUrl);
        }
        m.el.querySelector('#f_preview_urls').value = JSON.stringify(previews); toast('Private PDF and six preview pages uploaded.', 'ok');
      } catch (previewError) { toast(`PDF uploaded, but preview images could not be generated: ${previewError.message}`, 'err'); }
    }));
    m.el.querySelectorAll('[data-private-up]').forEach((input) => input.addEventListener('change', async () => {
      const file = input.files[0]; if (!file) return;
      const field = E[key]?.fields.find((item) => `f_${item.k}` === input.dataset.privateUp);
      const maxSize = field?.maxSize || 50 * 1024 * 1024;
      if (file.size > maxSize) return toast(`File exceeds the ${Math.round(maxSize / 1024 / 1024)} MB limit.`, 'err');
      if (field?.k === 'video_path' && !file.type.startsWith('video/')) return toast('Choose a video file.', 'err');
      const courseId = m.el.querySelector('#f_course_id')?.value;
      if (!courseId) return toast('Select a course before uploading its resource.', 'err');
      const path = `${courseId}/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      toast('Uploading private course resource…');
      const { error } = await supabase.storage.from('course-materials').upload(path, file, { upsert: false, contentType: file.type });
      if (error) return toast(`Upload failed: ${error.message}`, 'err');
      m.el.querySelector(`#${input.dataset.privateUp}`).value = path;
      toast('Resource uploaded privately', 'ok');
    }));
    m.el.querySelectorAll('[data-private-download]').forEach((button) => button.addEventListener('click', async () => {
      const objectPath = m.el.querySelector(`#${button.dataset.privateDownload}`).value;
      if (!objectPath) return;
      const { data, error } = await supabase.storage.from('course-materials').createSignedUrl(objectPath, 3600);
      if (error || !data?.signedUrl) return toast('Could not create a secure download link.', 'err');
      window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
    }));
    m.el.querySelector('#prevBtn')?.addEventListener('click', () => { const g = (k) => m.el.querySelector(`#f_${k}`)?.value || ''; const pm = modal({ title: 'Preview', wide: true, body: '<div id="pv"></div>' }); pm.el.querySelector('#pv').attachShadow({ mode: 'open' }).innerHTML = `<link rel="stylesheet" href="assets/css/style.css"><style>${sanitizeCSS(g(e.preview.css))}</style><div class="prose" style="max-width:none">${sanitizeHTML(g(e.preview.html))}</div>`; });
    m.el.querySelector('#saveBtn')?.addEventListener('click', async (ev) => {
      let v = {}; const errs = [];
      for (const f of e.fields) {
        if (f.ro || (editing && f.lockEdit)) continue;
        const el = m.el.querySelector(`#f_${f.k}`); let x;
        if (f.type === 'check') x = el.checked;
        else if (f.type === 'refs') x = [...el.selectedOptions].map((option) => option.value);
        else x = el.value.trim();
        if (f.type === 'lines') x = x.split('\n').map((s) => s.trim()).filter(Boolean);
        else if (f.type === 'json') { try { x = x ? JSON.parse(x) : (Array.isArray(f.def) ? f.def : (f.k === 'faqs' ? [] : {})); } catch { errs.push(`${f.l}: not valid JSON`); continue; } }
        else if (f.type === 'number') x = x === '' ? null : Number(x) - (f.off ? 1 : 0);
        else if (f.type === 'datetime') x = x ? new Date(x).toISOString() : null;
        else if (f.type === 'ref' || f.type === 'select' || typeof x === 'string') x = x === '' && (f.opt || f.type !== 'select') ? null : x;
        if (f.req && (x === null || x === '' || (Array.isArray(x) && !x.length))) errs.push(`${f.l} is required`);
        v[f.k] = x;
      }
      if (e.slugFrom && 'slug' in v) v.slug = slugify(v.slug || v[e.slugFrom] || '');
      if (key === 'pages' && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v.slug || '')) errs.push('Slug may only contain lowercase letters, numbers and hyphens');
      if (key === 'resources') {
        const validExternal = !v.external_url || /^https?:\/\/[^\s]+$/i.test(v.external_url);
        if (!v.object_path && !v.external_url) errs.push('Upload a file or enter an external HTTP(S) URL');
        else if (!validExternal) errs.push('Resource URL must start with https:// or http://');
      }
      if (key === 'library') {
        if (!v.object_path && !v.url) errs.push('Upload a PDF or add an external website URL.');
        if (v.pricing === 'paid' && !v.object_path) errs.push('Paid library items must be uploaded as a private PDF.');
        if (v.pricing === 'paid' && !(Number(v.price) > 0)) errs.push('Enter a price greater than zero for paid items.');
        if (v.object_path) v.url = null;
        if (v.pricing === 'free') v.price = 0;
      }
      if (key === 'exams') {
        if (v.is_final && v.module_id) errs.push('Final assessments must not be attached to a module');
        if (!v.is_final && !v.module_id) errs.push('Choose a module or mark this as the final assessment');
        if (Number(v.pass_mark) < 50) errs.push('The minimum passing score is 50%.');
        if (v.is_final) v.module_id = null;
        if (!Number.isInteger(Number(v.duration_min)) || Number(v.duration_min) < 1 || Number(v.duration_min) > 180) errs.push('Quiz duration must be between 1 and 180 minutes.');
      }
      if (key === 'certificates') { /* names required above */ }
      if (key === 'assignments' && (!Number.isFinite(Number(v.max_score)) || Number(v.max_score) <= 0)) errs.push('Maximum score must be greater than zero.');
      if (errs.length) return toast(errs[0], 'err');
      if (key === 'submissions' && v.score !== null) {
        const { data: gradeAssignment, error: gradeAssignmentError } = await supabase.from('assignments').select('max_score').eq('id', row.assignment_id).maybeSingle();
        if (gradeAssignmentError || !gradeAssignment) return toast('Could not verify the assignment score limit. Try again.', 'err');
        if (Number(v.score) < 0 || Number(v.score) > Number(gradeAssignment.max_score)) return toast(`The grade must be between 0 and ${gradeAssignment.max_score}.`, 'err');
      }
      const tutorIds = key === 'courses' ? [...new Set(v.tutor_ids || [])] : null;
      if (key === 'courses') { delete v.tutor_ids; v.tutor_id = tutorIds[0] || null; }
      if (e.before) v = e.before(v);
      const c = e.confirmSave?.(v); if (c && !confirm(c)) return;
      setBusy(ev.currentTarget, true, 'Saving');
      const r = editing ? await supabase.from(e.table).update(v).eq('id', row.id) : await supabase.from(e.table).insert(v).select('id').single();
      if (r.error) { setBusy(ev.currentTarget, false); return toast(r.error.code === '23505' ? 'That slug or value already exists.' : r.error.message, 'err'); }
      let saveMessage = 'Saved', saveMessageType = 'ok';
      if (key === 'submissions' && m.el.dataset.aiReviewId && v.score !== null) {
        const { data: decision, error: reviewError } = await supabase.rpc('acknowledge_assignment_ai_review', { p_review_id:m.el.dataset.aiReviewId });
        if (reviewError) { saveMessage = 'Grade saved, but its AI review record remains pending.'; saveMessageType = 'err'; }
        else saveMessage = decision === 'accepted' ? 'Tutor approved the AI suggestion.' : 'Tutor adjusted and saved the AI suggestion.';
      }
      if (key === 'courses') {
        const courseId = editing ? row.id : r.data?.id;
        const { data: current, error: lookupError } = await supabase.from('course_tutors').select('tutor_id').eq('course_id', courseId);
        if (lookupError) { setBusy(ev.currentTarget, false); toast(`Course saved; tutor assignments were not changed: ${lookupError.message}`, 'err'); m.close(); list(key); return; }
        const existing = (current || []).map((link) => link.tutor_id);
        const additions = tutorIds.filter((id) => !existing.includes(id)).map((tutor_id) => ({ course_id: courseId, tutor_id }));
        if (additions.length) {
          const { error: addError } = await supabase.from('course_tutors').insert(additions);
          if (addError) { setBusy(ev.currentTarget, false); toast(`Course saved; tutor assignments were not changed: ${addError.message}`, 'err'); m.close(); list(key); return; }
        }
        const removals = existing.filter((id) => !tutorIds.includes(id));
        if (removals.length) {
          const { error: removeError } = await supabase.from('course_tutors').delete().eq('course_id', courseId).in('tutor_id', removals);
          if (removeError) { setBusy(ev.currentTarget, false); toast(`Course saved; some former tutor assignments remain: ${removeError.message}`, 'err'); m.close(); list(key); return; }
        }
      }
      toast(saveMessage, saveMessageType); m.close(); Object.keys(refCache).forEach((k) => delete refCache[k]); onSaved ? onSaved() : list(key);
    });
  }

  async function dash() {
    const c = (t, f) => { let q = supabase.from(t).select('id', { count: 'exact', head: true }); if (f) q = f(q); return q.then((r) => r.count ?? 0); };
    if (me.role === T) {
      const ids = await assignedCourseIds();
      const [{ data: students }, sections, groups] = await Promise.all([
        supabase.rpc('get_my_course_students'),
        ids.length ? c('lessons', (q) => q.in('course_id', ids)) : Promise.resolve(0),
        c('community_groups', (q) => q.eq('is_active', true)),
      ]);
      const studentCount = new Set((students || []).map((student) => student.student_id)).size;
      $('panel').innerHTML = `<section class="dashboard-welcome"><div><span class="eyebrow">Teaching workspace</span><h2>Good to see you, ${esc((me.full_name || 'tutor').split(' ')[0])}</h2><p>Your courses, learners, and teaching tools in one place.</p></div><button class="btn btn-lime" data-v="builder">Build a course</button></section><div class="kpis"><button class="kpi lime" data-v="students"><span>Enrolled students</span><b>${studentCount}</b><small>Across your assigned courses</small></button><button class="kpi" data-v="courses"><span>Assigned courses</span><b>${ids.length}</b><small>Your teaching portfolio</small></button><button class="kpi" data-v="builder"><span>Course sections</span><b>${sections}</b><small>Lessons available to learners</small></button><button class="kpi" data-v="community-view"><span>Community groups</span><b>${groups}</b><small>Stay connected with learners</small></button></div><div class="panel dashboard-workspace"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Quick access</span><h2>Teaching workspace</h2><p class="muted">Get to the tools you use most.</p></div></div><div class="dashboard-actions"><button class="dashboard-action" data-v="builder"><span class="dashboard-action-icon">${icon('book', '', 20)}</span><strong>Course builder</strong><small>Create modules and lessons</small><span class="dashboard-action-arrow">→</span></button><button class="dashboard-action" data-v="students"><span class="dashboard-action-icon">${icon('users', '', 20)}</span><strong>My students</strong><small>Review enrolled learners</small><span class="dashboard-action-arrow">→</span></button><button class="dashboard-action" data-v="community-view"><span class="dashboard-action-icon">${icon('users', '', 20)}</span><strong>Community groups</strong><small>Open learner groups</small><span class="dashboard-action-arrow">→</span></button></div></div>`;
      return;
    }
    const auditSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [st, co, en, pend, sub, securityResult, ticketResult] = await Promise.all([c('profiles', (q) => q.eq('role', 'student')), c('courses'), c('enrollments', (q) => q.eq('status', 'active')), c('payments', (q) => q.eq('status', 'pending')), c('newsletter_subscribers'), supabase.from('security_audit_log').select('id', { count: 'exact', head: true }).gte('created_at', auditSince), supabase.from('ticket_verification_logs').select('id', { count: 'exact', head: true }).gte('verified_at', auditSince)]);
    const securityEvents = securityResult.error ? '—' : securityResult.count ?? 0;
    const ticketChecks = ticketResult.error ? '—' : ticketResult.count ?? 0;
    const { data: paid } = await supabase.from('payments').select('amount').eq('status', 'success');
    const tot = (paid || []).reduce((n, p) => n + Number(p.amount), 0);
    $('panel').innerHTML = `<section class="dashboard-welcome"><div><span class="eyebrow">Platform overview</span><h2>Welcome back, ${esc((me.full_name || 'admin').split(' ')[0])}</h2><p>Here’s what’s happening across Courssins today.</p></div><div class="dashboard-overview-actions"><button class="btn btn-lime btn-sm" data-v="analytics">${icon('chart', '', 16)}System analytics</button><span class="dashboard-overview-mark" aria-hidden="true">${icon('home', '', 26)}</span></div></section><div class="dashboard-section-head"><div><span class="dashboard-kicker">At a glance</span><h2>Platform activity</h2></div></div><div class="kpis"><button class="kpi lime" data-v="students"><span>Students</span><b>${st}</b><small>Registered learners</small></button><button class="kpi" data-v="courses"><span>Courses</span><b>${co}</b><small>In your catalog</small></button><button class="kpi" data-v="enrollments"><span>Active enrolments</span><b>${en}</b><small>Currently learning</small></button><button class="kpi" data-v="payments"><span>Pending payments</span><b>${pend}</b><small>Awaiting review</small></button></div>
    <div class="kpis dashboard-secondary-kpis"><button class="kpi" data-v="payments"><span>Verified payments</span><b>${money(tot)}</b><small>Successfully recorded</small></button><button class="kpi" data-v="subscribers"><span>Newsletter subscribers</span><b>${sub}</b><small>Community updates</small></button><button class="kpi" data-v="security_logs"><span>Security events</span><b>${securityEvents}</b><small>${securityResult.error ? 'Apply security audit migration to enable' : 'Audit events in the last 30 days'}</small></button><button class="kpi" data-v="ticket_verification_logs"><span>Ticket verifications</span><b>${ticketChecks}</b><small>${ticketResult.error ? 'Ticket audit data unavailable' : 'Verifications in the last 30 days'}</small></button></div>
    <div class="panel dashboard-workspace"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Shortcuts</span><h2>Quick actions</h2><p class="muted">Common tasks, ready when you are.</p></div></div><div class="dashboard-actions">${allowed.some(([k]) => k === 'courses') ? `<button class="dashboard-action" data-v="courses"><span class="dashboard-action-icon">${icon('book', '', 20)}</span><strong>Manage courses</strong><small>Review the course catalog</small><span class="dashboard-action-arrow">→</span></button>` : ''}${allowed.some(([k]) => k === 'blog') ? `<button class="dashboard-action" data-v="blog"><span class="dashboard-action-icon">${icon('file', '', 20)}</span><strong>Write an article</strong><small>Create a blog post</small><span class="dashboard-action-arrow">→</span></button>` : ''}${allowed.some(([k]) => k === 'payments') ? `<button class="dashboard-action" data-v="payments"><span class="dashboard-action-icon">${icon('card', '', 20)}</span><strong>Review payments</strong><small>Check recent transactions</small><span class="dashboard-action-arrow">→</span></button>` : ''}${allowed.some(([k]) => k === 'lessons') ? `<button class="dashboard-action" data-v="lessons"><span class="dashboard-action-icon">${icon('play', '', 20)}</span><strong>Add lessons</strong><small>Update course content</small><span class="dashboard-action-arrow">→</span></button>` : ''}</div></div>`;
  }

  async function analytics() {
    const now = new Date();
    const activeSince = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
    const signupSince = analyticsRangeDays ? new Date(now.getTime() - analyticsRangeDays * 24 * 60 * 60 * 1000).toISOString() : null;
    let signupQuery = supabase.from('profiles').select('id', { count: 'exact', head: true });
    if (signupSince) signupQuery = signupQuery.gte('created_at', signupSince);
    const [users, activeCount, recentSignups, courses, enrollments] = await Promise.all([
      supabase.from('profiles').select('id,full_name,email,country,role,is_active,created_at', { count: 'exact' }).order('created_at', { ascending: false }).limit(300),
      supabase.from('user_activity').select('user_id', { count: 'exact', head: true }).gte('last_seen_at', activeSince),
      signupQuery,
      supabase.from('courses').select('id', { count: 'exact', head: true }).eq('published', true),
      supabase.from('enrollments').select('id', { count: 'exact', head: true }).eq('status', 'active'),
    ]);
    const userRows = (users.data || []).slice(0, 100);
    const userIds = userRows.map((user) => user.id);
    const latestActivity = userIds.length
      ? await supabase.from('user_activity').select('user_id,last_seen_at').in('user_id', userIds)
      : { data: [], error: null };
    const queryResults = [
      ['accounts', users], ['live user count', activeCount], ['recent activity', latestActivity],
      ['new accounts', recentSignups], ['courses', courses], ['enrolments', enrollments],
    ];
    queryResults.forEach(([label, result]) => {
      if (result.error) console.warn(`[courssins] Analytics ${label} query failed:`, result.error.code || 'request_failed');
    });
    if (users.error) {
      $('panel').innerHTML = empty('Account analytics unavailable', 'We could not load user accounts. Confirm that your account has administrator access and that the analytics migrations are applied.');
      return;
    }

    const activityUnavailable = Boolean(activeCount.error || latestActivity.error);
    const lastSeen = new Map((latestActivity.data || []).map((activity) => [activity.user_id, activity.last_seen_at]));
    const activeCutoff = now.getTime() - 5 * 60 * 1000;
    const userActivityUnavailable = Boolean(latestActivity.error);
    const countLabel = (result) => result.error ? '—' : (result.count || 0).toLocaleString();
    const countDetail = (result, detail) => result.error ? 'Data temporarily unavailable' : detail;
    const roleOptions = [['all', 'All roles'], ['student', 'Students'], ['tutor', 'Tutors'], ['admin', 'Admins'], ['super_admin', 'Super admins']];
    const statusOptions = [['all', 'All account statuses'], ['active', 'Active'], ['disabled', 'Disabled']];
    const selected = (value, current) => value === current ? 'selected' : '';
    $('panel').innerHTML = `<section class="analytics-hero"><div><span class="dashboard-kicker">System analytics</span><h2>Know what is happening across your learning platform.</h2><p>Live activity is based on signed-in accounts seen within the last five minutes. Metrics refresh every minute.</p></div><div class="analytics-hero-actions"><label class="analytics-control"><span>Reporting period</span><select class="input" id="analyticsPeriod"><option value="7" ${selected('7', String(analyticsRangeDays))}>Last 7 days</option><option value="30" ${selected('30', String(analyticsRangeDays))}>Last 30 days</option><option value="90" ${selected('90', String(analyticsRangeDays))}>Last 90 days</option><option value="all" ${selected('all', analyticsRangeDays ? String(analyticsRangeDays) : 'all')}>All time</option></select></label><button class="btn btn-lime btn-sm" type="button" data-analytics-refresh>${icon('refresh', '', 16)}Refresh</button></div></section>
      ${activityUnavailable ? '<div class="alert info analytics-data-notice">Live activity is not available. Apply the system analytics activity migration and verify administrator access; account and course totals remain available.</div>' : ''}
      <div class="kpis analytics-kpis">
        <article class="kpi"><span>Registered users</span><b>${(users.count ?? (users.data || []).length).toLocaleString()}</b><small>All platform accounts</small></article>
        <article class="kpi lime analytics-live-kpi"><span><i aria-hidden="true"></i>Live users</span><b>${activeCount.error ? '—' : (activeCount.count || 0).toLocaleString()}</b><small>${activeCount.error ? 'Live count unavailable' : 'Active in the last five minutes'}</small></article>
        <article class="kpi"><span>New accounts</span><b>${countLabel(recentSignups)}</b><small>${countDetail(recentSignups, analyticsRangeDays ? `Created in the last ${analyticsRangeDays} days` : 'Created since launch')}</small></article>
        <article class="kpi"><span>Published courses</span><b>${countLabel(courses)}</b><small>${countDetail(courses, 'Available in the catalogue')}</small></article>
        <article class="kpi"><span>Active enrolments</span><b>${countLabel(enrollments)}</b><small>${countDetail(enrollments, 'Currently active')}</small></article>
      </div>
      <section class="panel analytics-users"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Account activity</span><h2>Users and recent activity</h2><p class="muted">Showing the latest ${userRows.length} accounts. Search and filters stay in this browser.</p></div></div>
        <div class="analytics-filters"><label class="analytics-control analytics-search"><span>Search accounts</span><input class="input" type="search" id="analyticsSearch" value="${esc(analyticsSearchTerm)}" placeholder="Name, email or country"></label><label class="analytics-control"><span>Role</span><select class="input" id="analyticsRoleFilter">${roleOptions.map(([value, label]) => `<option value="${value}" ${selected(value, analyticsRoleFilter)}>${label}</option>`).join('')}</select></label><label class="analytics-control"><span>Status</span><select class="input" id="analyticsStatusFilter">${statusOptions.map(([value, label]) => `<option value="${value}" ${selected(value, analyticsStatusFilter)}>${label}</option>`).join('')}</select></label></div>
        <div class="table-wrap"><table class="data"><thead><tr><th>Name</th><th>Email</th><th>Country on account</th><th>Role</th><th>Joined</th><th>Last active</th><th>Status</th></tr></thead><tbody id="analyticsUserRows">${userRows.map((user) => {
          const seen = lastSeen.get(user.id);
          const live = !userActivityUnavailable && user.is_active && seen && new Date(seen).getTime() >= activeCutoff;
          const role = user.role || 'student';
          const accountStatus = user.is_active ? 'active' : 'disabled';
          const activityLabel = userActivityUnavailable ? 'Unavailable' : seen ? fmtDate(seen) : 'Not recorded';
          const statusLabel = !user.is_active ? 'Disabled' : userActivityUnavailable ? 'Unavailable' : live ? 'Live now' : 'Inactive';
          return `<tr data-role="${esc(role)}" data-status="${accountStatus}"><td>${esc(user.full_name || 'Unnamed account')}</td><td>${esc(user.email || '—')}</td><td>${esc(user.country || '—')}</td><td>${esc(role.replace('_', ' '))}</td><td>${esc(fmtDate(user.created_at))}</td><td>${esc(activityLabel)}</td><td><span class="analytics-status ${live ? 'is-live' : ''}">${esc(statusLabel)}</span></td></tr>`;
        }).join('') || '<tr><td colspan="7">No user accounts found.</td></tr>'}</tbody></table></div>
        <p class="analytics-privacy">Country is the value supplied in the user’s account. This dashboard does not collect or display IP addresses.</p>
      </section>`;
    const applyAnalyticsFilters = () => {
      const term = analyticsSearchTerm.trim().toLowerCase();
      $('analyticsUserRows').querySelectorAll('tr[data-role]').forEach((row) => {
        row.hidden = (analyticsRoleFilter !== 'all' && row.dataset.role !== analyticsRoleFilter)
          || (analyticsStatusFilter !== 'all' && row.dataset.status !== analyticsStatusFilter)
          || (term && !row.textContent.toLowerCase().includes(term));
      });
    };
    $('analyticsSearch').addEventListener('input', (event) => {
      analyticsSearchTerm = event.currentTarget.value;
      applyAnalyticsFilters();
    });
    $('analyticsRoleFilter').addEventListener('change', (event) => {
      analyticsRoleFilter = event.currentTarget.value;
      applyAnalyticsFilters();
    });
    $('analyticsStatusFilter').addEventListener('change', (event) => {
      analyticsStatusFilter = event.currentTarget.value;
      applyAnalyticsFilters();
    });
    $('analyticsPeriod').addEventListener('change', (event) => {
      analyticsRangeDays = event.currentTarget.value === 'all' ? 0 : Number(event.currentTarget.value);
      go('analytics');
    });
    applyAnalyticsFilters();
    document.querySelector('[data-analytics-refresh]').addEventListener('click', () => go('analytics'));
  }

  async function communityBrowse() {
    const { data, error } = await supabase.from('community_groups').select('id,title,description,category,platform,invite_url,image_url,course:courses(title)').eq('is_active',true).order('sort_order').order('title');
    if (error) { $('panel').innerHTML = empty('Community groups unavailable','We could not load active community groups.'); return; }
    $('panel').innerHTML = data?.length ? `<div class="dashboard-section-head"><div><span class="dashboard-kicker">Learner community</span><h2>Community groups</h2><p class="muted">Share these official WhatsApp and Telegram groups with your learners.</p></div></div><div class="community-card-grid">${data.map((group) => `<article class="community-card">${group.image_url ? `<img src="${esc(group.image_url)}" alt="" loading="lazy">` : `<div class="community-card-mark">${icon('users','',24)}</div>`}<span class="chip">${esc(group.category)}</span><h3>${esc(group.title)}</h3><p>${esc(group.description)}</p><small>${group.course?.title ? `For ${esc(group.course.title)}` : 'Open to all learners'}</small><a class="btn btn-lime btn-sm" href="${esc(group.invite_url)}" target="_blank" rel="noopener noreferrer">Join on ${group.platform === 'whatsapp' ? 'WhatsApp' : 'Telegram'} ${icon('external','',15)}</a></article>`).join('')}</div>` : empty('No active groups yet','Community groups appear here after an administrator adds them.');
  }

  async function aiConfiguration() {
    const data = await requestGroqAi({action:'admin_status'});
    const prov = data.providers || { groq:{ configured:data.configured, model:data.model }, gemini:{ configured:false, model:'' } };
    const state = (p) => p.configured ? 'Key present' : 'Not set';
    const order = (data.active_order || []).map((n) => n === 'groq' ? 'Groq' : 'Gemini').join(' → ') || 'None configured';
    $('panel').innerHTML = `<section class="panel ai-admin"><span class="dashboard-kicker">AI · server configuration</span><h2>AI configuration</h2><p class="muted">API keys stay in Supabase Edge Function secrets and are never returned to this dashboard.</p><div class="kpis"><article class="kpi ${data.configured ? 'lime' : ''}"><span>Gateway</span><b>${data.configured ? 'Ready' : 'Needs setup'}</b><small>Provider order: ${esc(order)}</small></article><article class="kpi ${prov.groq.configured ? 'lime' : ''}"><span>Groq</span><b>${state(prov.groq)}</b><small>${esc(prov.groq.model || '')}</small></article><article class="kpi ${prov.gemini.configured ? 'lime' : ''}"><span>Google Gemini</span><b>${state(prov.gemini)}</b><small>${esc(prov.gemini.model || '')}</small></article><article class="kpi"><span>Limits</span><b>${data.daily_limits.per_user}/day</b><small>Per account · ${data.daily_limits.platform}/day platform</small></article></div><div class="ai-notice">With <code>AI_PROVIDER=auto</code> the gateway tries Groq first and falls back to Gemini if Groq is rate-limited or fails. Set <code>AI_PROVIDER=gemini</code> or <code>groq</code> to force one.</div><p class="hint">Supabase Edge Function secrets: <code>GROQ_API_KEY</code>, <code>GROQ_MODEL</code>, <code>GEMINI_API_KEY</code>, <code>GEMINI_MODEL</code> (default gemini-2.5-flash), <code>AI_PROVIDER</code>. Redeploy the <code>groq-ai</code> function after changing them.</p><button class="btn btn-outline" data-v="ai-usage">View usage monitoring</button></section>`;
  }

  async function aiUsage() {
    const data = await requestGroqAi({action:'admin_status'});
    const { data: days } = await supabase.from('ai_platform_usage_daily').select('usage_date,request_count,input_tokens,output_tokens,reserved_tokens').order('usage_date',{ascending:false}).limit(30);
    $('panel').innerHTML = `<section class="panel ai-admin"><div class="dashboard-section-head"><div><span class="dashboard-kicker">AI</span><h2>AI usage monitoring</h2><p class="muted">Daily requests, token consumption, and recent activity.</p></div><button class="btn btn-outline btn-sm" data-v="ai-config">AI configuration</button></div><div class="kpis"><article class="kpi lime"><span>Requests today</span><b>${data.today.request_count}</b><small>${data.daily_limits.platform} daily app limit</small></article><article class="kpi"><span>Input tokens today</span><b>${Number(data.today.input_tokens).toLocaleString()}</b><small>Measured from provider usage</small></article><article class="kpi"><span>Output tokens today</span><b>${Number(data.today.output_tokens).toLocaleString()}</b><small>Measured from provider usage</small></article><article class="kpi"><span>All requests</span><b>${data.total_requests.toLocaleString()}</b><small>Successful and failed attempts</small></article></div><h3>Recent activity</h3><div class="table-wrap"><table class="data"><thead><tr><th>Time (UTC)</th><th>Account</th><th>Action</th><th>Status</th><th>Tokens</th></tr></thead><tbody>${data.recent.map((row) => `<tr><td>${esc(new Date(row.created_at).toLocaleString('en-GB',{timeZone:'UTC'}))}</td><td>${esc(row.user_id.slice(0,8))}…</td><td>${esc(row.action)}</td><td>${esc(row.status)}</td><td>${Number(row.input_tokens+row.output_tokens).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="5">No AI requests yet.</td></tr>'}</tbody></table></div><h3 style="margin-top:24px">Daily totals</h3><div class="table-wrap"><table class="data"><thead><tr><th>Date (UTC)</th><th>Requests</th><th>Input tokens</th><th>Output tokens</th></tr></thead><tbody>${(days || []).map((row) => `<tr><td>${esc(row.usage_date)}</td><td>${row.request_count}</td><td>${Number(row.input_tokens).toLocaleString()}</td><td>${Number(row.output_tokens).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="4">No usage records yet.</td></tr>'}</tbody></table></div></section>`;
  }

  const get = (o, p) => p.split('.').reduce((a, k) => a?.[k], o) ?? '';
  const put = (o, p, v) => { const ks = p.split('.'); ks.slice(0, -1).reduce((a, k) => (a[k] ||= {}), o)[ks.at(-1)] = v; };
  async function homepageVideoManager({ standalone = false } = {}) {
    const { data: homepageVideoRows, error: homepageVideosError } = await supabase.from('homepage_videos').select('id,title,video_url,media_path,published,position').order('position');
    if (homepageVideosError) console.warn('[courssins] Homepage video list unavailable:', homepageVideosError.code || 'request_failed');
    if (standalone) $('panel').innerHTML = '<p class="muted" style="margin-bottom:16px;max-width:70ch">Add MP4 uploads or supported video links, then choose which items appear on the homepage.</p>';
    const homeVideoRow = (item = {}) => `<div class="list-item homepage-video-row" data-home-video-row data-home-video-path="${esc(item.media_path || '')}">
      <div class="grow"><div class="field"><label>Video title</label><input class="input" maxlength="120" data-home-video-title value="${esc(item.title || '')}"></div>
      <div class="field"><label>MP4 or supported video URL</label><input class="input" type="url" maxlength="2048" data-home-video-url value="${esc(item.video_url || '')}" placeholder="https://..."></div>
      <div class="row-2"><label class="btn btn-ghost" style="width:max-content">${icon('upload', '', 16)}Upload MP4<input type="file" accept="video/mp4,.mp4" data-home-video-file hidden></label>
      <label class="check"><input type="checkbox" data-home-video-published ${item.published ? 'checked' : ''}> Published on homepage</label></div></div>
      <button class="btn btn-outline btn-sm" type="button" data-home-video-remove aria-label="Remove video">Remove</button></div>`;
    $('panel').insertAdjacentHTML('beforeend', `${homepageVideosError ? '<div class="alert err">Homepage video management is unavailable. Apply the homepage video publishing migration, then reload this page.</div>' : ''}
      <form class="panel" id="homepageVideosForm"><h2>Homepage videos and updates</h2><p class="muted">Publish up to 12 items; all published items appear on the homepage. Supports MP4 uploads, YouTube, Instagram, Facebook, TikTok, X, and Vimeo HTTPS URLs. MP4 uploads are capped at 500 MB and may be further limited by your Supabase project settings.</p>
      <div id="homepageVideoRows">${(homepageVideoRows || []).map(homeVideoRow).join('')}</div>
      <div class="btn-row"><button class="btn btn-outline" type="button" id="homepageVideoAdd" ${homepageVideosError ? 'disabled' : ''}>Add video</button><button class="btn btn-dark" type="submit" ${homepageVideosError ? 'disabled' : ''}>Save homepage videos</button></div></form>`);
    const homeVideoRows = $('homepageVideoRows');
    homeVideoRows.addEventListener('input', (event) => {
      if (event.target.matches('[data-home-video-url]')) event.target.closest('[data-home-video-row]').dataset.homeVideoPath = '';
    });
    $('homepageVideoAdd').addEventListener('click', () => {
      if (homeVideoRows.querySelectorAll('[data-home-video-row]').length >= 12) return toast('A maximum of 12 homepage videos is allowed.', 'err');
      homeVideoRows.insertAdjacentHTML('beforeend', homeVideoRow());
    });
    homeVideoRows.addEventListener('click', (event) => {
      if (event.target.closest('[data-home-video-remove]')) event.target.closest('[data-home-video-row]')?.remove();
    });
    homeVideoRows.addEventListener('change', async (event) => {
      const input = event.target.closest('[data-home-video-file]');
      const file = input?.files?.[0];
      if (!file) return;
      if (file.type !== 'video/mp4' || !/\.mp4$/i.test(file.name)) {
        input.value = '';
        return toast('Choose a valid MP4 video file.', 'err');
      }
      if (file.size > 500 * 1024 * 1024) {
        input.value = '';
        return toast('Homepage videos must be 500 MB or smaller.', 'err');
      }
      const path = `homepage-videos/${crypto.randomUUID()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      const videoStorage = supabase.storage.from('homepage-videos');
      const { error: uploadError } = await videoStorage.upload(path, file, { upsert: false, contentType: 'video/mp4' });
      if (uploadError) {
        console.warn('[courssins] Homepage video upload failed:', uploadError.code || 'request_failed');
        return toast('Video upload failed. Check the Supabase project upload limit and try again.', 'err');
      }
      const row = input.closest('[data-home-video-row]');
      row.querySelector('[data-home-video-url]').value = videoStorage.getPublicUrl(path).data.publicUrl;
      row.dataset.homeVideoPath = path;
      toast('MP4 uploaded', 'ok');
    });
    $('homepageVideosForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const rows = [...homeVideoRows.querySelectorAll('[data-home-video-row]')];
      if (rows.length > 12) return toast('A maximum of 12 homepage videos is allowed.', 'err');
      const videos = rows.map((row) => ({
        title: row.querySelector('[data-home-video-title]').value.trim(),
        video_url: row.querySelector('[data-home-video-url]').value.trim(),
        media_path: row.dataset.homeVideoPath || null,
        published: row.querySelector('[data-home-video-published]').checked,
      }));
      if (videos.some((item) => !item.title || !videoEmbed(item.video_url, item.title))) {
        return toast('Each video needs a title and a valid HTTPS MP4 or supported video URL.', 'err');
      }
      const button = event.currentTarget.querySelector('button[type="submit"]');
      setBusy(button, true, 'Saving');
      const { error: saveError } = await supabase.rpc('replace_homepage_videos', { p_videos: videos });
      setBusy(button, false);
      if (saveError) {
        console.warn('[courssins] Homepage video save failed:', saveError.code || 'request_failed');
        return toast('Save failed. Confirm the homepage-video migration is applied and your account has Admin access.', 'err');
      }
      toast('Homepage videos saved', 'ok');
    });
  }
  async function site() {
    const S = await getSettings();
    $('panel').innerHTML = `<p class="muted" style="margin-bottom:16px;max-width:70ch">Edit what visitors see on the homepage, footer and certificates. Changes are live as soon as you save.</p>` + SITE_SPEC.map((sec) => {
      const cur = S[sec.key] || (sec.key === 'certificate' ? { organisation: 'Courssins Technology Institute', signatory_name: 'Abdulmannan Sulayman', signatory: 'Director of Studies' } : {});
      let inner = '';
      if (sec.rows) inner = `<div class="table-wrap"><table class="data"><thead><tr><th>Number</th><th>Suffix</th><th>Label</th></tr></thead><tbody>${[0, 1, 2, 3].map((i) => `<tr>${sec.rows.map((k) => `<td><input class="input" style="height:44px" data-k="${i}.${k}" value="${esc(cur[i]?.[k] ?? '')}"></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
      else inner = sec.fields.map(([k, l, t]) => `<div class="field"><label>${l}</label>${t === 'textarea' ? `<textarea class="input" data-k="${k}">${esc(get(cur, k))}</textarea>` : t === 'image' ? `<div style="display:flex;gap:8px"><input class="input" data-k="${k}" value="${esc(get(cur, k))}" placeholder="Upload a signature image" readonly><label class="btn btn-ghost" style="flex:none;height:54px">${icon('upload', '', 18)}Upload<input type="file" hidden data-setting-image="${k}" accept="image/*"></label></div>` : `<input class="input" data-k="${k}" value="${esc(get(cur, k))}">`}</div>`).join('') + (sec.json ? `<div class="field"><label>Cards (JSON)</label><textarea class="input" data-json="${sec.json}" style="min-height:220px;font-family:monospace;font-size:.85rem">${esc(JSON.stringify(cur[sec.json] || [], null, 2))}</textarea><span class="hint">Each card: icon, title, text${sec.key === 'why' ? ', href, cta' : ''}. Set "highlight": true or "active": true on the card that should be lime.</span></div>` : '');
      return `<form class="panel" data-sec="${sec.key}" novalidate><h2>${sec.title}</h2>${inner}<button class="btn btn-dark" type="submit">Save ${sec.title.toLowerCase().split(' ')[0]}</button></form>`;
    }).join('');
    const hero = S.hero || {};
    const heroImages = Array.isArray(hero.images) ? hero.images : hero.image_url ? [hero.image_url] : [];
    $('panel').insertAdjacentHTML('beforeend', `<form class="panel" id="heroSlidesForm"><h2>Hero banner slides</h2><div class="field"><label for="heroSlides">Slide image URLs, one per line</label><textarea class="input" id="heroSlides" style="min-height:120px">${esc(heroImages.join('\n'))}</textarea></div><div class="field"><label class="btn btn-ghost" style="width:max-content">${icon('upload', '', 16)}Upload images<input type="file" id="heroSlideUpload" accept="image/*" multiple hidden></label><span class="hint">Images are uploaded to the public media bucket and rotate in the homepage banner.</span></div><button class="btn btn-dark" type="submit">Save banner slides</button></form>`);
    await homepageVideoManager();
    const homeSections = [
      ['stats', 'Statistics'], ['talent', 'How we teach'], ['why', 'Why Courssins'], ['courses', 'Featured courses'], ['tutor-request', 'Apply to teach'], ['videos', 'Videos and updates'],
      ['tutors', 'Tutors'], ['testimonials', 'Testimonials'], ['blog', 'Latest articles'], ['membership', 'Newsletter'],
    ];
    const sectionValues = new Map((Array.isArray(S.home_sections) ? S.home_sections : []).map((item) => [item.key, item]));
    $('panel').insertAdjacentHTML('beforeend', `<form class="panel" id="homeSectionsForm"><h2>Homepage sections</h2><div class="table-wrap"><table class="data"><thead><tr><th>Section</th><th>Visible</th><th>Order</th></tr></thead><tbody>${homeSections.map(([key, label], index) => {
      const value = sectionValues.get(key) || { visible: true, order: index };
      return `<tr><td>${label}</td><td><input type="checkbox" data-section-visible="${key}" ${value.visible !== false ? 'checked' : ''} aria-label="Show ${label}"></td><td><input class="input" type="number" min="0" max="99" data-section-order="${key}" value="${Number.isFinite(Number(value.order)) ? Number(value.order) : index}" aria-label="Order for ${label}"></td></tr>`;
    }).join('')}</tbody></table></div><button class="btn btn-dark" type="submit">Save homepage sections</button></form>`);

    $('heroSlidesForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const btn = ev.currentTarget.querySelector('button[type="submit"]');
      setBusy(btn, true, 'Uploading and saving');
      const urls = $('heroSlides').value.split('\n').map((url) => url.trim()).filter(Boolean);
      for (const file of $('heroSlideUpload').files) {
        if (file.size > 10 * 1024 * 1024) { setBusy(btn, false); return toast(`${file.name} exceeds the 10 MB image limit.`, 'err'); }
        const path = `homepage/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
        const { error: uploadError } = await supabase.storage.from('media').upload(path, file, { upsert: false, contentType: file.type });
        if (uploadError) { setBusy(btn, false); return toast(`Image upload failed: ${uploadError.message}`, 'err'); }
        urls.push(supabase.storage.from('media').getPublicUrl(path).data.publicUrl);
      }
      const images = [...new Set(urls)];
      const value = { ...(S.hero || {}), images, image_url: images[0] || '' };
      const { error } = await supabase.from('settings').upsert({ key: 'hero', value, updated_at: new Date().toISOString() });
      setBusy(btn, false);
      if (error) toast(error.message, 'err');
      else { S.hero = value; toast('Hero slides saved', 'ok'); }
    });

    $('homeSectionsForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const value = homeSections.map(([key], index) => ({
        key,
        visible: $('homeSectionsForm').querySelector(`[data-section-visible="${key}"]`).checked,
        order: Math.max(0, Math.min(99, Number($('homeSectionsForm').querySelector(`[data-section-order="${key}"]`).value) || index)),
      }));
      const btn = ev.currentTarget.querySelector('button[type="submit"]');
      setBusy(btn, true, 'Saving');
      const { error } = await supabase.from('settings').upsert({ key: 'home_sections', value, updated_at: new Date().toISOString() });
      setBusy(btn, false);
      if (error) toast(error.message, 'err');
      else { S.home_sections = value; toast('Homepage sections saved', 'ok'); }
    });

    $('panel').querySelectorAll('[data-setting-image]').forEach((input) => input.addEventListener('change', async () => {
      const file = input.files[0]; if (!file) return;
      if (file.size > 10 * 1024 * 1024) return toast('Signature image must be 10 MB or smaller.', 'err');
      const path = `certificate/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      const { error } = await supabase.storage.from('media').upload(path, file, { upsert: false, contentType: file.type });
      if (error) return toast(`Signature upload failed: ${error.message}`, 'err');
      input.closest('.field').querySelector('[data-k]').value = supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
      toast('Signature image uploaded', 'ok');
    }));
    $('panel').querySelectorAll('form[data-sec]').forEach((f) => f.addEventListener('submit', async (ev) => {
      ev.preventDefault(); const sec = SITE_SPEC.find((s) => s.key === f.dataset.sec); let val;
      if (sec.rows) { val = []; [0, 1, 2, 3].forEach((i) => { const o = {}; sec.rows.forEach((k) => (o[k] = f.querySelector(`[data-k="${i}.${k}"]`).value.trim())); o.value = Number(o.value) || 0; if (o.label) val.push(o); }); }
      else { val = { ...(S[sec.key] || {}) }; f.querySelectorAll('[data-k]').forEach((i) => put(val, i.dataset.k, i.value.trim())); const j = f.querySelector('[data-json]'); if (j) { try { val[j.dataset.json] = JSON.parse(j.value || '[]'); } catch { return toast('Cards JSON is not valid.', 'err'); } } }
      const btn = f.querySelector('button'); setBusy(btn, true, 'Saving');
      const { error } = await supabase.from('settings').upsert({ key: sec.key, value: val, updated_at: new Date().toISOString() }); setBusy(btn, false);
      error ? toast(error.message, 'err') : toast('Saved', 'ok');
    }));
  }

  async function tutorProfile() {
    const [{ data: tutor, error }, { data: staffProfile }] = await Promise.all([supabase.from('tutors').select('*').eq('user_id', me.id).maybeSingle(), supabase.from('profiles').select('address').eq('id', me.id).maybeSingle()]);
    if (error) { $('panel').innerHTML = empty('Could not load profile', error.message); return; }
    if (!tutor) { $('panel').innerHTML = empty('Tutor profile not linked', 'Ask a Super Admin to link your login to a tutor profile.'); return; }
    $('panel').innerHTML = `<form class="panel" id="tutorProfileForm" style="max-width:760px"><h2>My tutor profile</h2>
      <div class="field"><label for="tpName">Full name</label><input class="input" id="tpName" maxlength="120" value="${esc(tutor.full_name || '')}" required></div>
      <div class="row-2"><div class="field"><label for="tpTitle">Professional title</label><input class="input" id="tpTitle" value="${esc(tutor.title || '')}"></div><div class="field"><label for="tpSpecialization">Specialization</label><input class="input" id="tpSpecialization" value="${esc(tutor.specialization || '')}"></div></div>
      <div class="field"><label for="tpBio">Biography</label><textarea class="input" id="tpBio" maxlength="4000">${esc(tutor.bio || '')}</textarea></div>
      <div class="field"><label for="tpExperience">Experience</label><textarea class="input" id="tpExperience" maxlength="3000">${esc(tutor.experience || '')}</textarea></div>
      <div class="row-2"><div class="field"><label for="tpQualifications">Qualifications, one per line</label><textarea class="input" id="tpQualifications">${esc(arr(tutor.qualifications).join('\n'))}</textarea></div><div class="field"><label for="tpExpertise">Areas of expertise, one per line</label><textarea class="input" id="tpExpertise">${esc(arr(tutor.expertise).join('\n'))}</textarea></div></div>
      <div class="field"><label for="tpImage">Profile photo</label><div style="display:flex;gap:8px"><input class="input" id="tpImage" value="${esc(tutor.image_url || '')}" readonly><label class="btn btn-ghost" style="height:54px;flex:none">${icon('upload', '', 18)}Upload<input id="tpImageUpload" type="file" accept="image/*" hidden></label></div></div>
      <div class="row-2"><div class="field"><label for="tpPhone">Staff ID phone</label><input class="input" id="tpPhone" maxlength="40" value="${esc(staffProfile?.phone || '')}"></div><div class="field"><label for="tpAddress">Staff ID address</label><input class="input" id="tpAddress" maxlength="240" value="${esc(staffProfile?.address || '')}"></div></div>
      <p class="hint">Your public profile shows your name, photo, biography and qualifications. Learners contact the school support team, not tutors directly. A Super Admin controls whether your profile is published.</p><button class="btn btn-lime" type="submit">Save profile</button></form>`;
    $('tpImageUpload').addEventListener('change', async (event) => {
      const file = event.currentTarget.files[0]; if (!file) return;
      if (file.size > 10 * 1024 * 1024) return toast('Profile image must be 10 MB or smaller.', 'err');
      const path = `tutors/${me.id}/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
      const { error: uploadError } = await supabase.storage.from('media').upload(path, file, { upsert: false, contentType: file.type });
      if (uploadError) return toast(`Profile image upload failed: ${uploadError.message}`, 'err');
      $('tpImage').value = supabase.storage.from('media').getPublicUrl(path).data.publicUrl;
      toast('Profile photo uploaded', 'ok');
    });
    $('tutorProfileForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = $('tpName').value.trim();
      if (name.length < 2) return toast('Enter your name.', 'err');
      const button = event.currentTarget.querySelector('button[type="submit"]');
      setBusy(button, true, 'Saving');
      const updates = {
        full_name: name,
        title: $('tpTitle').value.trim(),
        specialization: $('tpSpecialization').value.trim(),
        bio: $('tpBio').value.trim(),
        experience: $('tpExperience').value.trim(),
        qualifications: $('tpQualifications').value.split('\n').map((value) => value.trim()).filter(Boolean),
        expertise: $('tpExpertise').value.split('\n').map((value) => value.trim()).filter(Boolean),
        image_url: $('tpImage').value.trim() || null,
      };
      const { error: saveError } = await supabase.from('tutors').update(updates).eq('id', tutor.id).eq('user_id', me.id);
      setBusy(button, false);
      if (saveError) return toast('Profile could not be saved.', 'err');
      const { error: addressError } = await supabase.from('profiles').update({ phone: $('tpPhone').value.trim(), address: $('tpAddress').value.trim() }).eq('id', me.id);
      if (addressError) return toast('Tutor profile saved, but the ID card address could not be updated.', 'err');
      Object.keys(refCache).forEach((key) => delete refCache[key]);
      toast('Tutor profile saved', 'ok');
    });
  }

  async function editModuleQuiz(module, exam) {
    const isFinal = Boolean(exam?.is_final) || !module;
    const questionCount = isFinal ? 15 : 7;
    let activeExam = exam;
    if (!activeExam) {
      const { data, error } = await supabase.from('exams').insert({ course_id: builderCourseId, module_id: isFinal ? null : module.id, is_final: isFinal, title: isFinal ? 'Final course quiz' : `Module ${module.position}: ${module.title} Quiz`, instructions: '', duration_min: 13, pass_mark: 50, published: false }).select('*').single();
      if (error) return toast(error.message, 'err');
      activeExam = data;
    }
    const { data: loadedQuestions, error: loadError } = await supabase.from('exam_questions').select('*').eq('exam_id', activeExam.id).order('position');
    if (loadError) return toast(loadError.message, 'err');
    const questions = [...(loadedQuestions || [])];
    while (questions.length < questionCount) questions.push({ exam_id: activeExam.id, question: '', options: ['', '', '', ''], correct_index: 0, short_answer_key: '', answer_explanation: '', difficulty: 'intermediate', question_type: 'multiple_choice', position: questions.length + 1 });
    const quizKind = isFinal ? 'final course quiz' : `Module ${module.position} quiz`;
    const renderQuestion = (q, index) => `<section class="panel" data-question="${q.id || ''}" style="margin-block:14px;padding:16px"><h3>Question ${index + 1}</h3><div class="field"><label>Question format</label><select class="input mq-type"><option value="multiple_choice" ${q.question_type === 'multiple_choice' ? 'selected' : ''}>Multiple choice</option><option value="true_false" ${q.question_type === 'true_false' ? 'selected' : ''}>True or false</option><option value="short_answer" ${q.question_type === 'short_answer' ? 'selected' : ''}>Short answer</option></select></div><div class="field"><label>Question</label><textarea class="input mq-question" maxlength="2000" required>${esc(q.question || '')}</textarea></div><div class="mq-objective"><div class="field"><label class="mq-options-label">Answer choices, one per line</label><textarea class="input mq-options" rows="4">${esc(arr(q.options).join('\n'))}</textarea></div><div class="field"><label class="mq-correct-label">Correct answer number</label><input class="input mq-correct" type="number" min="1" max="4" value="${Math.max(1,Number(q.correct_index ?? 0) + 1)}"></div></div><div class="field mq-short" hidden><label>Accepted short answers, one per line</label><textarea class="input mq-short-key" maxlength="1200" placeholder="One correct answer or accepted variant per line">${esc(q.short_answer_key || '')}</textarea><span class="hint">Matching ignores case and repeated whitespace. The answer key is private and is never sent to the learner.</span></div><div class="field"><label>Answer explanation (shown after submission)</label><textarea class="input mq-explanation" maxlength="2000">${esc(q.answer_explanation || '')}</textarea></div></section>`;
    const body = `<form id="moduleQuizForm"><div class="row-2"><div class="field"><label for="mqTitle">Quiz title</label><input class="input" id="mqTitle" maxlength="160" required value="${esc(activeExam.title)}"></div><div class="field"><label for="mqDuration">Time limit (minutes)</label><input class="input" id="mqDuration" type="number" min="1" max="180" value="${Number(activeExam.duration_min) || 13}"></div></div><div class="field"><label for="mqInstructions">Instructions</label><textarea class="input" id="mqInstructions" maxlength="2000">${esc(activeExam.instructions || '')}</textarea></div><div class="field"><label for="mqPass">Pass mark (%)</label><input class="input" id="mqPass" type="number" min="50" max="100" value="${Math.max(50, Number(activeExam.pass_mark) || 50)}"></div><p class="hint">${isFinal ? 'Final quizzes need exactly 15 questions.' : 'Module quizzes need exactly seven questions.'} Objective answers are graded automatically; short answers match a tutor-approved answer key while ignoring case and repeated whitespace.</p>${questions.slice(0, questionCount).map(renderQuestion).join('')}<label class="check"><input id="mqPublish" type="checkbox" ${activeExam.published ? 'checked' : ''}> Publish quiz for enrolled students</label><p class="hint">${isFinal ? 'Published final quizzes appear in students’ quiz list after their course modules are complete.' : 'Published quizzes appear for enrolled students after the module sections are complete.'}</p></form>`;
    const m = modal({ title: quizKind, wide: true, body, actions: '<button class="btn btn-lime" id="saveModuleQuiz">Save quiz</button>' });
    const updateQuestionType = (card) => {
      const type = card.querySelector('.mq-type').value, isShort = type === 'short_answer', isTrueFalse = type === 'true_false';
      card.querySelector('.mq-objective').hidden = isShort; card.querySelector('.mq-short').hidden = !isShort;
      card.querySelector('.mq-options-label').textContent = isTrueFalse ? 'Choices (True and False)' : 'Answer choices, one per line';
      card.querySelector('.mq-correct-label').textContent = `Correct answer number (1–${isTrueFalse ? 2 : 4})`;
      card.querySelector('.mq-correct').max = isTrueFalse ? '2' : '4';
      if (isTrueFalse) card.querySelector('.mq-options').value = 'True\nFalse';
    };
    m.el.querySelectorAll('[data-question]').forEach((card) => { updateQuestionType(card); card.querySelector('.mq-type').addEventListener('change', () => updateQuestionType(card)); });
    m.el.querySelector('#saveModuleQuiz').addEventListener('click', async (event) => {
      const cards = [...m.el.querySelectorAll('[data-question]')];
      const prepared = cards.map((card, index) => { const type = card.querySelector('.mq-type').value; const shortKey = card.querySelector('.mq-short-key').value.split('\n').map((value) => value.trim()).filter(Boolean); const options = type === 'short_answer' ? [] : card.querySelector('.mq-options').value.split('\n').map((value) => value.trim()).filter(Boolean); return { id: card.dataset.question || undefined, exam_id: activeExam.id, question: card.querySelector('.mq-question').value.trim(), options, correct_index: type === 'short_answer' ? -1 : Number(card.querySelector('.mq-correct').value) - 1, short_answer_key: type === 'short_answer' ? shortKey.join('\n') : null, answer_explanation:card.querySelector('.mq-explanation').value.trim() || null, question_type:type, difficulty:'intermediate', position: index + 1 }; });
      const isValid = (q) => q.question && (q.question_type === 'short_answer' ? q.short_answer_key && !q.options.length : q.question_type === 'true_false' ? q.options.length === 2 && q.options[0].toLowerCase() === 'true' && q.options[1].toLowerCase() === 'false' && q.correct_index >= 0 && q.correct_index < 2 : q.options.length === 4 && q.options.every(Boolean) && q.correct_index >= 0 && q.correct_index < 4);
      const validQuestions = prepared.every(isValid);
      const startedQuestions = prepared.some((q) => q.question || q.options.length || q.short_answer_key);
      const publish = m.el.querySelector('#mqPublish').checked;
      if (!m.el.querySelector('#mqTitle').value.trim()) return toast('Enter a quiz title.', 'err');
      if (publish && (!validQuestions || prepared.length !== questionCount)) return toast(`Complete all ${questionCount} questions with valid answer keys before publishing.`, 'err');
      if (startedQuestions && !validQuestions) return toast('Each started question needs a valid format, question, and answer key.', 'err');
      setBusy(event.currentTarget, true, 'Saving');
      const existing = prepared.filter((q) => q.id), added = prepared.filter((q) => !q.id && q.question);
      if (existing.length) {
        const { error } = await supabase.from('exam_questions').upsert(existing, { onConflict: 'id' });
        if (error) { setBusy(event.currentTarget, false); return toast(error.message, 'err'); }
      }
      if (added.length) {
        const { error } = await supabase.from('exam_questions').insert(added);
        if (error) { setBusy(event.currentTarget, false); return toast(error.message, 'err'); }
      }
      const blankIds = prepared.filter((q) => q.id && !q.question).map((q) => q.id);
      if (blankIds.length) { const { error } = await supabase.from('exam_questions').delete().in('id', blankIds); if (error) { setBusy(event.currentTarget, false); return toast(error.message, 'err'); } }
      const extraQuestionIds = (loadedQuestions || []).slice(questionCount).map((q) => q.id);
      if (extraQuestionIds.length) { const { error } = await supabase.from('exam_questions').delete().in('id', extraQuestionIds); if (error) { setBusy(event.currentTarget, false); return toast(error.message, 'err'); } }
      const { error: examSaveError } = await supabase.from('exams').update({ title: m.el.querySelector('#mqTitle').value.trim(), instructions: m.el.querySelector('#mqInstructions').value.trim(), duration_min: Number(m.el.querySelector('#mqDuration').value) || 13, pass_mark: Math.max(50, Number(m.el.querySelector('#mqPass').value) || 50), module_id: isFinal ? null : module.id, is_final: isFinal, published: publish }).eq('id', activeExam.id);
      if (examSaveError) { setBusy(event.currentTarget, false); return toast(examSaveError.message, 'err'); }
      m.close(); toast(publish ? 'Quiz saved and published for students' : 'Quiz draft saved', 'ok'); courseBuilder(builderCourseId);
    });
  }

  // Guided checklist shown at the top of the course builder so a tutor always knows the next step.
  function builderGuide(moduleRows, lessonRows, examRows, assignmentRows) {
    const hasModule = moduleRows.length > 0;
    const hasLesson = lessonRows.length > 0;
    const hasAssessment = examRows.length > 0 || assignmentRows.length > 0;
    const hasLive = moduleRows.some((m) => m.is_published !== false) && lessonRows.some((l) => l.is_published !== false);
    const steps = [
      ['Create a module', 'A module is a chapter of your course, like “Week 1: Basics”.', hasModule],
      ['Add lessons', 'Write notes or attach a video inside each module.', hasLesson],
      ['Add a quiz or assignment', 'Optional but recommended to check understanding.', hasAssessment],
      ['Publish', 'Published lessons become visible to enrolled students.', hasLive && hasLesson],
    ];
    const current = steps.findIndex((step) => !step[2]);
    if (!hasModule) {
      return `<section class="builder-start"><div class="builder-start-mark">${icon('book', '', 28)}</div><div class="builder-start-copy"><span class="dashboard-kicker">New course · nothing to clean up</span><h2>Start this course from scratch</h2><p>This course is empty, so you decide the structure. Begin with one module, then add lessons inside it. You can reorder, edit and publish at any time.</p></div><div class="builder-start-actions"><button class="btn btn-lime btn-lg" type="button" data-builder-start>${icon('plus', '', 18)}Add first module</button><button class="btn btn-ghost" type="button" data-builder-ai>${icon('sparkle', '', 16)}Draft an outline with AI instead</button></div></section>
      <ol class="builder-steps" aria-label="Course building steps">${steps.map(([title, text], index) => `<li class="${index === 0 ? 'is-current' : ''}"><span class="builder-step-num">${index + 1}</span><div><strong>${title}</strong><small>${text}</small></div></li>`).join('')}</ol>`;
    }
    return `<ol class="builder-steps" aria-label="Course building progress">${steps.map(([title, text, done], index) => `<li class="${done ? 'is-done' : index === current ? 'is-current' : ''}"><span class="builder-step-num">${done ? icon('check', '', 14) : index + 1}</span><div><strong>${title}</strong><small>${index === current ? text : done ? 'Done' : 'Up next'}</small></div></li>`).join('')}</ol>`;
  }

  async function courseBuilder(courseId) {
    $('panel').innerHTML = '<div class="card skeleton" style="min-height:260px"></div>';
    let courseQuery = supabase.from('courses').select('id,title,description,short_description,duration,outcomes,lessons_start_at').order('sort_order');
    if (me.role === T) {
      const { data: tutorRows, error: tutorError } = await supabase.from('tutors').select('id').eq('user_id', me.id);
      if (tutorError) { $('panel').innerHTML = empty('Could not find your tutor profile', tutorError.message); return; }
      const tutorIds = (tutorRows || []).map((tutor) => tutor.id);
      if (!tutorIds.length) { $('panel').innerHTML = empty('Tutor profile is not linked', 'Ask an admin to link your login to your tutor profile before you build quizzes.'); return; }
      const { data: assignments, error: assignmentError } = await supabase.from('course_tutors').select('course_id').in('tutor_id', tutorIds);
      if (assignmentError) { $('panel').innerHTML = empty('Could not load your assigned courses', assignmentError.message); return; }
      const assignedIds = [...new Set((assignments || []).map((assignment) => assignment.course_id))];
      if (!assignedIds.length) { $('panel').innerHTML = empty('No courses assigned', 'Ask an admin to assign a course to your tutor profile before creating or publishing its quizzes.'); return; }
      courseQuery = courseQuery.in('id', assignedIds);
    }
    const { data: courses, error } = await courseQuery;
    if (error) { $('panel').innerHTML = empty('Could not load courses', error.message); return; }
    if (!courses?.length) { $('panel').innerHTML = empty('No courses assigned', 'Create a course or ask an admin to assign one to you.'); return; }
    const selectedCourse = courseId || builderCourseId || courses[0].id;
    if (!courses.some((course) => course.id === selectedCourse)) return courseBuilder(courses[0].id);
    builderCourseId = selectedCourse;
    const [moduleResult, lessonResult, resourceResult, examResult, assignmentResult] = await Promise.all([
      supabase.from('course_modules').select('*').eq('course_id', selectedCourse).order('position'),
      supabase.from('lessons').select('*').eq('course_id', selectedCourse).order('position'),
      supabase.from('course_resources').select('id,title,resource_type,published').eq('course_id', selectedCourse).order('created_at', { ascending: false }),
      supabase.from('exams').select('*').eq('course_id', selectedCourse).order('created_at'),
      supabase.from('assignments').select('id,title,module_id,is_published,position').eq('course_id',selectedCourse).order('position'),
    ]);
    const loadError = moduleResult.error || lessonResult.error || resourceResult.error || examResult.error || assignmentResult.error;
    if (loadError) { $('panel').innerHTML = empty('Could not load course quizzes and learning content', loadError.message); return; }
    const modules = moduleResult.data, lessons = lessonResult.data, resources = resourceResult.data, exams = examResult.data;
    const moduleRows = modules || [];
    const lessonRows = lessons || [];
    const resourceRows = resources || [];
    const examRows = exams || [];
    const assignmentRows = assignmentResult.data || [];
    const finalQuiz = examRows.find((exam) => exam.is_final);
    $('panel').innerHTML = `<div class="tools"><label class="label" for="builderCourse">Course</label><select class="input" id="builderCourse" style="max-width:460px">${courses.map((course) => `<option value="${course.id}" ${course.id === selectedCourse ? 'selected' : ''}>${esc(course.title)}</option>`).join('')}</select><span class="grow"></span><button class="btn btn-lime btn-sm" id="addModule">${icon('plus', '', 16)}${moduleRows.length ? 'Add module' : 'Start: add first module'}</button></div>
      ${builderGuide(moduleRows, lessonRows, examRows, assignmentRows)}
      <details class="builder-ai"${moduleRows.length ? '' : ' id="builderAiDetails"'}><summary><span class="builder-ai-badge">${icon('sparkle', '', 16)}</span><span><strong>AI helpers</strong><small>Optional · draft modules, lessons, course outlines and assignments, or get teaching ideas</small></span></summary>
      <section class="panel ai-course-builder"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Module assistant</span><h2>Draft a module</h2><p class="muted">Generate a module with lesson notes and learning materials. Review and edit the proposal before saving it as an unpublished draft.</p></div></div><form id="moduleAiForm"><div class="row-2"><div class="field"><label for="aiModuleTopic">Module topic</label><input class="input" id="aiModuleTopic" maxlength="300" placeholder="e.g. Responsive web design" required></div><div class="field"><label for="aiModuleInstructions">Additional instructions</label><input class="input" id="aiModuleInstructions" maxlength="500" placeholder="Optional focus, tools, or constraints"></div></div><button class="btn btn-dark" type="submit" id="generateModule">${icon('sparkle', '', 16)}Generate module</button></form><div id="aiModuleProposal" hidden></div></section>
      <section class="panel ai-course-builder"><div class="dashboard-section-head"><div><span class="dashboard-kicker">AI course assistant</span><h2>Draft a course structure</h2><p class="muted">Generate an editable outline. It stays unpublished until you review and publish each module and lesson.</p></div></div><form id="courseAiForm"><div class="row-2"><div class="field"><label for="aiAudience">Target audience</label><input class="input" id="aiAudience" maxlength="300" placeholder="e.g. Beginners with basic computer skills" required></div><div class="field"><label for="aiDuration">Course duration</label><input class="input" id="aiDuration" maxlength="100" value="${esc(courses.find((course) => course.id === selectedCourse)?.duration || '')}" placeholder="e.g. 8 weeks"></div></div><div class="field"><label for="aiOutcomes">Learning outcomes (one per line)</label><textarea class="input" id="aiOutcomes" rows="3" maxlength="2500" required>${esc(arr(courses.find((course) => course.id === selectedCourse)?.outcomes).join('\n'))}</textarea></div><div class="row-2"><div class="field"><label for="aiDifficulty">Difficulty</label><select class="input" id="aiDifficulty"><option>Beginner</option><option>Intermediate</option><option>Advanced</option></select></div><div class="field"><label for="aiInstructions">Additional instructions</label><input class="input" id="aiInstructions" maxlength="500" placeholder="Optional focus, tools, or constraints"></div></div><button class="btn btn-dark" type="submit" id="generateCourseOutline">${icon('sparkle', '', 16)}Generate outline</button></form><div id="aiCourseProposal" hidden></div></section>
      <section class="panel ai-course-builder"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Assignment assistant</span><h2>Draft an assignment</h2><p class="muted">Generate an editable assignment from a reviewed module. It is saved as an unpublished draft.</p></div></div><form id="assignmentAiForm"><div class="row-2"><div class="field"><label for="aiAssignModule">Reviewed module</label><select class="input" id="aiAssignModule" required>${moduleRows.map((module) => `<option value="${module.id}" ${module.is_published === false ? 'disabled' : ''}>${esc(module.title)}${module.is_published === false ? ' · draft' : ''}</option>`).join('')}</select></div><div class="field"><label for="aiAssignPrompt">What should learners do?</label><input class="input" id="aiAssignPrompt" maxlength="500" value="Create an assignment based on this module." required></div></div><button class="btn btn-dark" type="submit" id="generateAssignment">${icon('sparkle', '', 16)}Generate assignment</button></form><div id="aiAssignmentProposal" hidden></div></section>
      </details>
      <div class="panel builder-course"><div class="section-head"><div><h2>${esc(courses.find((course) => course.id === selectedCourse)?.title || '')}</h2><p class="muted">${moduleRows.length} module${moduleRows.length === 1 ? '' : 's'} · ${lessonRows.length} lesson${lessonRows.length === 1 ? '' : 's'} · ${resourceRows.length} resource${resourceRows.length === 1 ? '' : 's'}</p></div><div class="btn-row"><button class="btn ${finalQuiz?.published ? 'btn-outline' : 'btn-lime'} btn-sm" data-edit-final="${finalQuiz?.id || ''}">${finalQuiz ? `Edit final quiz · ${finalQuiz.published ? 'Published' : 'Draft'}` : 'Create final quiz'}</button><button class="btn btn-dark btn-sm" id="addResource">${icon('upload', '', 16)}Upload resource</button></div></div>
      ${moduleRows.map((module) => {
        const moduleLessons = lessonRows.filter((lesson) => lesson.module_id === module.id);
        const moduleQuiz = examRows.find((exam) => exam.module_id === module.id);
        return `<section class="panel"><div class="tools"><div class="grow"><h3>Module ${module.position}: ${esc(module.title)}</h3><p class="muted">${esc(module.summary || '')} · ${module.is_published === false ? 'Draft' : 'Published'}</p></div><button class="btn btn-ghost btn-sm" data-edit-module="${module.id}">Edit module</button><button class="btn btn-outline btn-sm" data-toggle-module-publish="${module.id}" data-published="${module.is_published !== false}">${module.is_published === false ? 'Publish module' : 'Unpublish module'}</button><button class="btn btn-outline btn-sm" data-auto-quiz="${module.id}">Generate quiz draft</button><button class="btn btn-dark btn-sm" data-edit-quiz="${module.id}">${moduleQuiz ? `Edit quiz${moduleQuiz.published ? ' · Published' : ' · Draft'}` : 'Build module quiz'}</button><button class="btn btn-lime btn-sm" data-add-lesson="${module.id}">${icon('plus', '', 16)}Add lesson</button></div>
          ${moduleLessons.length ? `<div class="list">${moduleLessons.map((lesson) => `<div class="list-item"><div class="grow"><strong>${esc(lesson.title)}</strong><p class="muted">${esc(lesson.duration_min ? `${lesson.duration_min} min` : lesson.video_url ? 'Video attached' : 'Lesson notes')} · ${lesson.is_published === false ? 'Draft' : 'Published'}</p></div><button class="btn btn-ghost btn-sm" data-edit-lesson="${lesson.id}">Edit lesson</button><button class="btn btn-outline btn-sm" data-toggle-lesson-publish="${lesson.id}" data-published="${lesson.is_published !== false}">${lesson.is_published === false ? 'Publish' : 'Unpublish'}</button></div>`).join('')}</div>` : '<p class="muted">No lessons in this module yet. Click “Add lesson” to write the first one.</p>'}</section>`;
      }).join('') }
      <section class="panel"><div class="tools"><div class="grow"><h3>Learning resources</h3><p class="muted">Private files are available only to enrolled students and assigned tutors.</p></div><button class="btn btn-dark btn-sm" data-v="resources">Manage resources</button></div>${resourceRows.slice(0, 5).map((resource) => `<p class="hint">${esc(resource.title)} · ${esc(resource.resource_type)} · ${resource.published ? 'Published' : 'Draft'}</p>`).join('')}</section>
      <div class="btn-row"><button class="btn btn-outline btn-sm" data-v="assignments">Manage assignments</button><button class="btn btn-outline btn-sm" data-v="students">View students</button></div></div>`;

    $('builderCourse').insertAdjacentHTML('afterend', `<label class="label" for="builderStartDate">Lessons start</label><input class="input" id="builderStartDate" type="datetime-local" value="${toLocal(courses.find((course) => course.id === selectedCourse)?.lessons_start_at || '')}" style="max-width:250px"><button class="btn btn-dark btn-sm" id="saveStartDate">Save schedule</button>`);
    $('builderCourse').addEventListener('change', (event) => courseBuilder(event.currentTarget.value));
    const tutorChat = tutorChatByCourse.get(selectedCourse) || [];
    const tutorChatPanel = document.createElement('section');
    tutorChatPanel.className = 'panel ai-course-builder tutor-ai-chat';
    tutorChatPanel.innerHTML = `<div class="dashboard-section-head"><div><span class="dashboard-kicker">Tutor learning support</span><h2>Ask the course assistant</h2><p class="muted">Discuss teaching and planning for this course. The assistant does not publish or change content.</p></div></div><div class="ai-notice">Do not include student names, contact details, grades, or other personal information in your prompts.</div><div class="ai-transcript tutor-ai-transcript" id="tutorAiTranscript" aria-live="polite"></div><form id="tutorAiChatForm" class="ai-compose"><label class="sr-only" for="tutorAiChatInput">Ask the course assistant</label><textarea class="input" id="tutorAiChatInput" maxlength="1200" rows="2" placeholder="Ask a course-related question…" required></textarea><button class="btn btn-dark" type="submit" id="tutorAiChatSubmit">${icon('arrow-right', '', 16)} Ask</button></form>`;
    $('assignmentAiForm').closest('.ai-course-builder').insertAdjacentElement('afterend', tutorChatPanel);
    const renderTutorChat = () => {
      const transcript = tutorChat.map((turn) => `<article class="ai-turn ${turn.role}"><strong>${turn.role === 'user' ? 'You' : 'Courssins AI'}</strong><p>${esc(turn.text)}</p></article>`).join('');
      $('tutorAiTranscript').innerHTML = transcript || '<div class="ai-empty"><strong>How can I help with this course?</strong><p>Ask for a teaching suggestion, an explanation, or help planning a lesson.</p></div>';
      $('tutorAiTranscript').scrollTo({ top: $('tutorAiTranscript').scrollHeight, behavior: 'smooth' });
    };
    renderTutorChat();
    $('moduleAiForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const current = courses.find((course) => course.id === selectedCourse);
      const button = $('generateModule');
      setBusy(button, true, 'Generating');
      try {
        const context = [
          `Course: ${current?.title || ''}`,
          `Description: ${current?.description || current?.short_description || ''}`,
          `Course outcomes: ${arr(current?.outcomes).join('; ')}`,
          `Existing modules: ${moduleRows.slice(0, 10).map((module) => `${module.title}: ${module.summary || ''}`).join('\n')}`,
        ].join('\n').slice(0, 3500);
        const response = await requestGroqAi({
          action: 'module_generate',
          course_id: selectedCourse,
          input: JSON.stringify({ module_topic: $('aiModuleTopic').value.trim(), additional_instructions: $('aiModuleInstructions').value.trim() }),
          context,
        });
        const proposal = $('aiModuleProposal');
        proposal.hidden = false;
        proposal.innerHTML = `<div class="field" style="margin-top:18px"><label for="aiModuleProposalJson">Review and edit the module and lesson drafts</label><textarea class="input" id="aiModuleProposalJson" rows="16" spellcheck="false">${esc(JSON.stringify(response.result, null, 2))}</textarea><span class="hint">Saving adds one unpublished module and its unpublished lessons. Nothing is published automatically.</span></div><button class="btn btn-lime" id="saveAiModule" type="button">Save reviewed module as draft</button>`;
        $('saveAiModule').addEventListener('click', async (saveEvent) => {
          let module;
          try { module = JSON.parse($('aiModuleProposalJson').value); } catch { return toast('The module must be valid JSON before it can be saved.', 'err'); }
          if (!module || typeof module !== 'object' || Array.isArray(module) || typeof module.title !== 'string' || !Array.isArray(module.lessons) || !module.lessons.length || module.lessons.length > 12 || module.lessons.some((lesson) => !lesson || typeof lesson.title !== 'string' || !lesson.title.trim())) {
            return toast('Add a module title and between 1 and 12 lesson titles before saving.', 'err');
          }
          setBusy(saveEvent.currentTarget, true, 'Saving draft');
          const { data, error: saveError } = await supabase.rpc('save_ai_course_outline', { p_course: selectedCourse, p_outline: { modules: [module] } });
          setBusy(saveEvent.currentTarget, false);
          if (saveError) return toast(saveError.message, 'err');
          toast(`Saved one unpublished module and ${data.lessons_added} unpublished lessons.`, 'ok');
          courseBuilder(selectedCourse);
        });
      } catch (aiError) {
        toast(aiError.message || 'The AI assistant is temporarily unavailable.', 'err');
      } finally {
        setBusy(button, false);
      }
    });
    $('tutorAiChatForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const input = $('tutorAiChatInput').value.trim();
      if (!input) return;
      const course = courses.find((item) => item.id === selectedCourse);
      const courseContext = [
        `Course: ${course?.title || ''}`,
        `Description: ${course?.description || course?.short_description || ''}`,
        `Learning outcomes: ${arr(course?.outcomes).join('; ')}`,
        `Modules and lessons: ${moduleRows.slice(0, 8).map((module) => `${module.title}: ${lessonRows.filter((lesson) => lesson.module_id === module.id).slice(0, 4).map((lesson) => `${lesson.title} — ${String(lesson.content || '').slice(0, 240)}`).join('; ')}`).join('\n')}`,
      ].join('\n').slice(0, 3400);
      const history = tutorChat.slice(-6).map((turn) => `${turn.role === 'user' ? 'Tutor' : 'Assistant'}: ${turn.text}`).join('\n').slice(-2000);
      const button = $('tutorAiChatSubmit');
      setBusy(button, true, 'Thinking');
      try {
        const response = await requestGroqAi({ action: 'tutor_chat', course_id: selectedCourse, input, context: `${courseContext}\n\nRecent conversation:\n${history}`.slice(0, 5500) });
        tutorChat.push({ role: 'user', text: input }, { role: 'assistant', text: String(response.result.answer || '').slice(0, 4000) });
        if (tutorChat.length > 12) tutorChat.splice(0, tutorChat.length - 12);
        tutorChatByCourse.set(selectedCourse, tutorChat);
        $('tutorAiChatInput').value = '';
        renderTutorChat();
      } catch (chatError) {
        toast(chatError.message || 'The AI assistant is temporarily unavailable.', 'err');
      } finally {
        setBusy(button, false);
      }
    });
    $('courseAiForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const current = courses.find((course) => course.id === selectedCourse);
      const outcomes = $('aiOutcomes').value.split(/\n+/).map((item) => item.trim()).filter(Boolean);
      if (!outcomes.length) return toast('Add at least one learning outcome.', 'err');
      const button = $('generateCourseOutline'); setBusy(button, true, 'Generating');
      try {
        const response = await requestGroqAi({ action:'course_outline', course_id:selectedCourse, input:JSON.stringify({ course_title:current?.title, course_description:current?.description || current?.short_description || '', target_audience:$('aiAudience').value.trim(), learning_outcomes:outcomes, duration:$('aiDuration').value.trim(), difficulty:$('aiDifficulty').value, additional_instructions:$('aiInstructions').value.trim() }) });
        const proposal = $('aiCourseProposal');
        proposal.hidden = false;
        proposal.innerHTML = `<div class="field" style="margin-top:18px"><label for="aiCourseProposalJson">Review and edit the proposed course structure</label><textarea class="input" id="aiCourseProposalJson" rows="18" spellcheck="false">${esc(JSON.stringify(response.result,null,2))}</textarea><span class="hint">Saving adds unpublished modules and lessons. Existing content stays in place.</span></div><button class="btn btn-lime" id="saveAiCourseOutline" type="button">Save reviewed outline as drafts</button>`;
        $('saveAiCourseOutline').addEventListener('click', async (saveEvent) => {
          let outline;
          try { outline = JSON.parse($('aiCourseProposalJson').value); } catch { return toast('The outline must be valid JSON before it can be saved.', 'err'); }
          const saveButton = saveEvent.currentTarget; setBusy(saveButton,true,'Saving drafts');
          const { data, error: saveError } = await supabase.rpc('save_ai_course_outline',{p_course:selectedCourse,p_outline:outline});
          setBusy(saveButton,false);
          if (saveError) return toast(saveError.message,'err');
          toast(`Saved ${data.modules_added} unpublished modules and ${data.lessons_added} unpublished lessons.`, 'ok');
          courseBuilder(selectedCourse);
        });
      } catch (aiError) { toast(aiError.message || 'The AI assistant is temporarily unavailable.', 'err'); }
      setBusy(button,false);
    });
    $('assignmentAiForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const module = moduleRows.find((row) => row.id === $('aiAssignModule').value);
      if (!module || module.is_published === false) return toast('Publish the reviewed module before generating its assignment.', 'err');
      const sourceLessons = lessonRows.filter((lesson) => lesson.module_id === module.id);
      if (!sourceLessons.length || sourceLessons.some((lesson) => lesson.is_published === false || !String(lesson.content || '').trim())) return toast('Publish all module lessons and add lesson notes before generating an assignment.', 'err');
      const button = $('generateAssignment'); setBusy(button,true,'Generating');
      try {
        const context = sourceLessons.map((lesson) => `Lesson: ${lesson.title}\n${String(lesson.content || '').slice(0,3500)}`).join('\n\n').slice(0,5500);
        const response = await requestGroqAi({action:'assignment_generate',course_id:selectedCourse,context,input:`${$('aiAssignPrompt').value.trim()} Module: ${module.title}.`});
        const proposal = $('aiAssignmentProposal'); proposal.hidden = false;
        proposal.innerHTML = `<div class="field" style="margin-top:18px"><label for="aiAssignmentProposalJson">Review and edit the proposed assignment</label><textarea class="input" id="aiAssignmentProposalJson" rows="16" spellcheck="false">${esc(JSON.stringify(response.result,null,2))}</textarea><span class="hint">Saving adds an unpublished assignment. A tutor must review it and publish it from Assignments.</span></div><button class="btn btn-lime" id="saveAiAssignment" type="button">Save reviewed assignment as draft</button>`;
        $('saveAiAssignment').addEventListener('click',async(saveEvent)=>{
          let draft; try { draft=JSON.parse($('aiAssignmentProposalJson').value); } catch { return toast('The assignment must be valid JSON before it can be saved.','err'); }
          if (typeof draft.title !== 'string' || draft.title.trim().length < 2 || typeof draft.instructions !== 'string' || !Array.isArray(draft.marking_criteria) || !Array.isArray(draft.submission_requirements)) return toast('The draft is missing a title, instructions, submission requirements, or marking criteria.','err');
          const fullInstructions=[draft.instructions,Array.isArray(draft.questions)?`Questions:\n${draft.questions.join('\n')}`:'',`Recommended deadline: ${draft.recommended_deadline || 'Set a deadline before publishing.'}`].filter(Boolean).join('\n\n');
          setBusy(saveEvent.currentTarget,true,'Saving draft');
          const {error:saveError}=await supabase.from('assignments').insert({course_id:selectedCourse,module_id:module.id,title:draft.title.trim().slice(0,160),instructions:fullInstructions.slice(0,12000),max_score:Math.max(1,Math.min(1000,Math.round(Number(draft.max_score)||100))),marking_rubric:draft.rubric?.length?draft.rubric:draft.marking_criteria,submission_requirements:draft.submission_requirements,position:Math.max(0,...assignmentRows.map((row)=>Number(row.position)||0))+1,is_published:false,is_project:false});
          setBusy(saveEvent.currentTarget,false);
          if(saveError)return toast(saveError.message,'err');
          toast('Unpublished assignment draft saved. Review and publish it when ready.','ok');
          courseBuilder(selectedCourse);
        });
      } catch (aiError) { toast(aiError.message || 'The AI could not generate the assignment.','err'); }
      setBusy(button,false);
    });
    $('saveStartDate').addEventListener('click', async (event) => {
      const raw = $('builderStartDate').value;
      const lessons_start_at = raw ? new Date(raw).toISOString() : null;
      setBusy(event.currentTarget, true, 'Saving');
      const { error: scheduleError } = await supabase.from('courses').update({ lessons_start_at }).eq('id', selectedCourse);
      setBusy(event.currentTarget, false);
      if (scheduleError) return toast(scheduleError.message, 'err');
      toast('Course schedule saved. Enrolled students have been notified.', 'ok');
      courseBuilder(selectedCourse);
    });
    $('panel').querySelector('[data-builder-start]')?.addEventListener('click', () => $('addModule').click());
    $('panel').querySelector('[data-builder-ai]')?.addEventListener('click', () => {
      const details = $('panel').querySelector('.builder-ai');
      if (details) { details.open = true; details.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
    $('addModule').addEventListener('click', () => {
      const formModal = modal({ title: 'Add module', body: '<form id="builderModuleForm"><div class="field"><label for="bmTitle">Module title</label><input class="input" id="bmTitle" required maxlength="160"></div><div class="field"><label for="bmSummary">Module description</label><textarea class="input" id="bmSummary" maxlength="1000"></textarea></div><div class="field"><label for="bmTopics">Lesson titles, one per line (optional)</label><textarea class="input" id="bmTopics" placeholder="Introduction\nGetting started\nBasic concepts"></textarea><span class="hint">Each line becomes an empty lesson you can fill in later. Leave blank to add lessons one by one.</span></div></form>', actions: '<button class="btn btn-lime" id="saveModule">Create module</button>' });
      formModal.el.querySelector('#saveModule').addEventListener('click', async (event) => {
        const title = formModal.el.querySelector('#bmTitle').value.trim();
        if (!title) return toast('Enter a module title.', 'err');
        const topics = formModal.el.querySelector('#bmTopics').value.split('\n').map((value) => value.trim()).filter(Boolean);
        setBusy(event.currentTarget, true, 'Creating');
        const position = moduleRows.filter((module) => module.title !== 'Career readiness: CV, resume and portfolio').reduce((max, module) => Math.max(max, Number(module.position) || 0), 0) + 1;
        const { data: created, error: createError } = await supabase.from('course_modules').insert({ course_id: selectedCourse, title, summary: formModal.el.querySelector('#bmSummary').value.trim(), topics, position }).select('id').single();
        if (createError) { setBusy(event.currentTarget, false); return toast(createError.message, 'err'); }
        if (topics.length) {
          const newLessons = topics.map((lessonTitle, index) => ({ course_id: selectedCourse, module_id: created.id, title: lessonTitle, content: '', position: position * 10 + index }));
          const { error: lessonError } = await supabase.from('lessons').insert(newLessons);
          if (lessonError) { setBusy(event.currentTarget, false); formModal.close(); await courseBuilder(selectedCourse); return toast(`Module created; lessons need retrying: ${lessonError.message}`, 'err'); }
        }
        formModal.close(); toast('Module created', 'ok'); courseBuilder(selectedCourse);
      });
    });
    $('panel').querySelectorAll('[data-edit-module]').forEach((button) => button.addEventListener('click', () => form('modules', moduleRows.find((module) => module.id === button.dataset.editModule), () => courseBuilder(selectedCourse))));
    $('panel').querySelectorAll('[data-edit-lesson]').forEach((button) => button.addEventListener('click', () => form('lessons', lessonRows.find((lesson) => lesson.id === button.dataset.editLesson), () => courseBuilder(selectedCourse))));
    $('panel').querySelectorAll('[data-toggle-module-publish],[data-toggle-lesson-publish]').forEach((button) => button.addEventListener('click', async () => {
      const isModule = button.hasAttribute('data-toggle-module-publish');
      const table = isModule ? 'course_modules' : 'lessons';
      const id = isModule ? button.dataset.toggleModulePublish : button.dataset.toggleLessonPublish;
      const next = button.dataset.published !== 'true';
      setBusy(button,true,next ? 'Publishing' : 'Saving');
      const { error: publishError } = await supabase.from(table).update({is_published:next}).eq('id',id);
      if (publishError) { setBusy(button,false); return toast(publishError.message,'err'); }
      toast(next ? 'Content published to eligible learners.' : 'Content returned to draft.','ok');
      courseBuilder(selectedCourse);
    }));
    $('panel').querySelectorAll('[data-edit-quiz]').forEach((button) => button.addEventListener('click', () => editModuleQuiz(moduleRows.find((module) => module.id === button.dataset.editQuiz), examRows.find((exam) => exam.module_id === button.dataset.editQuiz))));
    $('panel').querySelector('[data-edit-final]')?.addEventListener('click', (event) => editModuleQuiz(null, finalQuiz));
    $('panel').querySelectorAll('[data-auto-quiz]').forEach((button) => button.addEventListener('click', async () => {
      const module = moduleRows.find((item) => item.id === button.dataset.autoQuiz); const sourceLessons = lessonRows.filter((lesson) => lesson.module_id === module.id);
      const existingQuiz = examRows.find((exam) => exam.module_id === module.id);
      if (existingQuiz) { toast('This module already has a quiz. Edit its draft or published version below.', 'info'); return editModuleQuiz(module, existingQuiz); }
      if (module.is_published === false || sourceLessons.some((lesson) => lesson.is_published === false)) return toast('Publish the reviewed module and lessons before generating its assessment.', 'err');
      if (!sourceLessons.length || sourceLessons.some((lesson) => !String(lesson.content || '').trim())) return toast('Add lesson notes to every lesson before generating a grounded quiz.', 'err');
      const m = modal({ title: 'Generate quiz draft with AI', body: `<p>The AI will draft four multiple-choice, two true-or-false, and one short-answer question from this module’s lesson notes. The draft stays unpublished until you review it.</p><div class="alert info">Tutor review of every question and answer key is required before publication.</div>`, actions: '<button class="btn btn-lime" id="makeAutoQuiz">Generate draft</button>' });
      m.el.querySelector('#makeAutoQuiz').addEventListener('click', async (event) => {
        setBusy(event.currentTarget,true,'Generating');
        let questions;
        try {
          const context = sourceLessons.map((lesson) => `Lesson: ${lesson.title}\n${String(lesson.content || '').slice(0,3500)}`).join('\n\n').slice(0,5500);
          const ai = await requestGroqAi({action:'quiz_generate',course_id:selectedCourse,context,input:'Create exactly seven distinct questions based only on these approved lesson notes: four multiple_choice questions with exactly four options and one exact answer, two true_false questions with options exactly ["True","False"] and answer exactly "True" or "False", and one short_answer question with options [] and a concise canonical answer key. For every question include a clear explanation and difficulty. Return exactly seven questions.'});
          questions = Array.isArray(ai.result.questions) ? ai.result.questions : [];
        } catch (aiError) { setBusy(event.currentTarget,false); return toast(aiError.message || 'The AI could not generate the quiz.', 'err'); }
        const normalized = questions.map((question) => String(question.question || '').trim().toLowerCase());
        const validQuestion = (question) => {
          if (!question.question?.trim() || !question.answer?.trim() || !Array.isArray(question.options)) return false;
          if (question.type === 'short_answer') return question.options.length === 0;
          if (question.type === 'true_false') return question.options.length === 2 && question.options[0] === 'True' && question.options[1] === 'False' && ['true','false'].includes(question.answer.toLowerCase());
          return question.type === 'multiple_choice' && question.options.length === 4 && question.options.every((option) => typeof option === 'string' && option.trim()) && question.options.some((option) => option.trim() === question.answer.trim());
        };
        const typeCounts = questions.reduce((counts, question) => ({ ...counts, [question.type]: (counts[question.type] || 0) + 1 }), {});
        const valid = questions.length === 7 && new Set(normalized).size === 7 && questions.every(validQuestion) && typeCounts.multiple_choice === 4 && typeCounts.true_false === 2 && typeCounts.short_answer === 1;
        if (!valid) { setBusy(event.currentTarget,false); return toast('The AI returned an incomplete or inconsistent quiz. Try generating it again.', 'err'); }
        const { data: exam, error: examError } = await supabase.from('exams').insert({course_id:selectedCourse,module_id:module.id,is_final:false,title:`Module ${module.position}: ${module.title} Quiz`,instructions:'AI-generated draft from lesson notes. Tutor review is required before publication.',duration_min:13,pass_mark:50,published:false}).select('*').single();
        if (examError) { setBusy(event.currentTarget,false); return toast(examError.message,'err'); }
        const rows = questions.map((question,index) => ({exam_id:exam.id,question:question.question.trim(),options:question.type === 'short_answer' ? [] : question.options.map((option)=>option.trim()),correct_index:question.type === 'short_answer' ? -1 : question.type === 'true_false' ? (question.answer.toLowerCase() === 'true' ? 0 : 1) : question.options.findIndex((option)=>option.trim()===question.answer.trim()),short_answer_key:question.type === 'short_answer' ? question.answer.trim().slice(0,1200) : null,answer_explanation:String(question.explanation || '').slice(0,2000),question_type:question.type,difficulty:question.difficulty,position:index+1}));
        const { error: questionError } = await supabase.from('exam_questions').insert(rows);
        if (questionError) { await supabase.from('exams').delete().eq('id',exam.id); setBusy(event.currentTarget,false); return toast(questionError.message,'err'); }
        m.close(); toast('Unpublished quiz draft created. Review all seven questions and answer keys before publishing.','ok'); editModuleQuiz(module,exam);
      });
    }));
    $('panel').querySelectorAll('[data-add-lesson]').forEach((button) => button.addEventListener('click', () => {
      const module = moduleRows.find((item) => item.id === button.dataset.addLesson);
      let lessonWasAiDraft = false;
      const formModal = modal({ title: `Add lesson to ${module.title}`, body: '<form id="builderLessonForm"><div class="field"><label for="blTitle">Lesson topic or title</label><input class="input" id="blTitle" required maxlength="160"></div><div class="field"><label for="blNotes">Lesson notes</label><textarea class="input" id="blNotes" maxlength="12000"></textarea></div><div class="field"><label for="blVideoTopic">Recommended video topic (optional)</label><input class="input" id="blVideoTopic" maxlength="500"></div><div class="field"><label for="blMaterials">Learning materials (one per line)</label><textarea class="input" id="blMaterials"></textarea></div><div class="field"><label for="blVideo">Video URL (optional)</label><input class="input" id="blVideo" type="url" placeholder="https://"></div><div class="field"><label for="blVideoFile">Or upload video from this device (up to 500 MB)</label><input class="input" id="blVideoFile" type="file" accept="video/*"></div><div class="field"><label for="blDuration">Duration in minutes</label><input class="input" id="blDuration" type="number" min="0"></div><label class="check"><input type="checkbox" id="blPreview"> Free preview</label></form>', actions: '<button class="btn btn-outline" id="generateLessonDraft">Draft lesson with AI</button><button class="btn btn-lime" id="saveLesson">Add lesson</button>' });
      formModal.el.querySelector('#generateLessonDraft').addEventListener('click', async (event) => {
        const topic = formModal.el.querySelector('#blTitle').value.trim();
        if (!topic) return toast('Enter a lesson topic first.', 'err');
        setBusy(event.currentTarget, true, 'Generating');
        try {
          const course = courses.find((item) => item.id === selectedCourse);
          const context = [
            `Course: ${course?.title || ''}`,
            `Course description: ${course?.description || course?.short_description || ''}`,
            `Module: ${module.title}`,
            `Module summary: ${module.summary || ''}`,
            `Learning objectives: ${arr(module.learning_objectives).join('; ')}`,
            `Existing lessons: ${lessonRows.filter((lesson) => lesson.module_id === module.id).map((lesson) => lesson.title).join('; ')}`,
          ].join('\n').slice(0, 3500);
          const response = await requestGroqAi({
            action: 'lesson_generate',
            course_id: selectedCourse,
            input: JSON.stringify({ lesson_topic: topic, additional_instructions: 'Create a clear, accurate lesson with practical notes and useful learning materials.' }),
            context,
          });
          const lesson = response.result;
          formModal.el.querySelector('#blTitle').value = String(lesson.title || topic).slice(0, 160);
          formModal.el.querySelector('#blNotes').value = String(lesson.notes || '').slice(0, 12000);
          formModal.el.querySelector('#blVideoTopic').value = String(lesson.video_topic || '').slice(0, 500);
          formModal.el.querySelector('#blMaterials').value = arr(lesson.materials).join('\n');
          lessonWasAiDraft = true;
          toast('Lesson draft generated. Review it before adding the lesson.', 'ok');
        } catch (aiError) {
          toast(aiError.message || 'The AI assistant is temporarily unavailable.', 'err');
        } finally {
          setBusy(event.currentTarget, false);
        }
      });
      formModal.el.querySelector('#saveLesson').addEventListener('click', async (event) => {
        const title = formModal.el.querySelector('#blTitle').value.trim();
        const video = formModal.el.querySelector('#blVideo').value.trim();
        const videoFile = formModal.el.querySelector('#blVideoFile').files[0];
        if (!title) return toast('Enter a lesson title.', 'err');
        if (video && !/^https?:\/\//i.test(video)) return toast('Video URLs must start with https:// or http://.', 'err');
        if (video && videoFile) return toast('Choose either a video URL or upload a video file.', 'err');
        if (videoFile && (!videoFile.type.startsWith('video/') || videoFile.size > 500 * 1024 * 1024)) return toast('Choose a video file up to 500 MB.', 'err');
        setBusy(event.currentTarget, true, 'Saving');
        const position = lessonRows.filter((lesson) => lesson.module_id === module.id).reduce((max, lesson) => Math.max(max, Number(lesson.position) || 0), module.position * 10 - 1) + 1;
        let videoPath = null;
        if (videoFile) { videoPath = `${selectedCourse}/${Date.now()}-${videoFile.name.replace(/[^a-z0-9._-]/gi, '_')}`; const { error: uploadError } = await supabase.storage.from('course-materials').upload(videoPath, videoFile, { upsert: false, contentType: videoFile.type }); if (uploadError) { setBusy(event.currentTarget, false); return toast(uploadError.message, 'err'); } }
        const { error: lessonError } = await supabase.from('lessons').insert({ course_id: selectedCourse, module_id: module.id, title, content: formModal.el.querySelector('#blNotes').value.trim(), video_topic: formModal.el.querySelector('#blVideoTopic').value.trim(), materials: formModal.el.querySelector('#blMaterials').value.split('\n').map((value) => value.trim()).filter(Boolean), video_url: video || null, video_path: videoPath, duration_min: Number(formModal.el.querySelector('#blDuration').value) || null, is_published: !lessonWasAiDraft, is_preview: formModal.el.querySelector('#blPreview').checked, position });
        if (lessonError && videoPath) await supabase.storage.from('course-materials').remove([videoPath]);
        if (lessonError) { setBusy(event.currentTarget, false); return toast(lessonError.message, 'err'); }
        formModal.close(); toast('Section added', 'ok'); courseBuilder(selectedCourse);
      });
    }));
    $('addResource').addEventListener('click', () => {
      const formModal = modal({ title: 'Upload learning resource', body: `<form id="builderResourceForm"><div class="field"><label for="brTitle">Resource title</label><input class="input" id="brTitle" required maxlength="160"></div><div class="field"><label for="brModule">Module</label><select class="input" id="brModule"><option value="">All unlocked modules</option>${moduleRows.map((module) => `<option value="${module.id}">${esc(module.title)}</option>`).join('')}</select></div><div class="field"><label for="brType">Type</label><select class="input" id="brType"><option value="video">Video</option><option value="pdf">PDF</option><option value="note">Notes</option><option value="assignment">Assignment file</option></select></div><div class="field"><label for="brDescription">Description or instructions</label><textarea class="input" id="brDescription" maxlength="2000"></textarea></div><div class="field"><label for="brFile">File (up to 50 MB)</label><input class="input" id="brFile" type="file" accept="video/*,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.txt"></div><div class="field"><label for="brUrl">Or external HTTP(S) URL</label><input class="input" id="brUrl" type="url" placeholder="https://"></div></form>`, actions: '<button class="btn btn-lime" id="saveResource">Save resource</button>' });
      formModal.el.querySelector('#saveResource').addEventListener('click', async (event) => {
        const title = formModal.el.querySelector('#brTitle').value.trim();
        const file = formModal.el.querySelector('#brFile').files[0];
        const external = formModal.el.querySelector('#brUrl').value.trim();
        if (!title || (!file && !external)) return toast('Enter a title and choose a file or external URL.', 'err');
        if (external && !/^https?:\/\//i.test(external)) return toast('External URLs must start with https:// or http://.', 'err');
        if (file && file.size > 50 * 1024 * 1024) return toast('Resource must be 50 MB or smaller.', 'err');
        setBusy(event.currentTarget, true, 'Uploading');
        let objectPath = null;
        if (file) {
          objectPath = `${selectedCourse}/${Date.now()}-${file.name.replace(/[^a-z0-9._-]/gi, '_')}`;
          const { error: uploadError } = await supabase.storage.from('course-materials').upload(objectPath, file, { upsert: false, contentType: file.type });
          if (uploadError) { setBusy(event.currentTarget, false); return toast(uploadError.message, 'err'); }
        }
        const { error: saveError } = await supabase.from('course_resources').insert({ course_id: selectedCourse, module_id: formModal.el.querySelector('#brModule').value || null, title, resource_type: formModal.el.querySelector('#brType').value, description: formModal.el.querySelector('#brDescription').value.trim() || null, object_path: objectPath, external_url: external || null, published: true });
        if (saveError) {
          if (objectPath) await supabase.storage.from('course-materials').remove([objectPath]);
          setBusy(event.currentTarget, false); return toast(saveError.message, 'err');
        }
        formModal.close(); toast('Resource uploaded', 'ok'); courseBuilder(selectedCourse);
      });
    });
  }

  async function roleManagement() {
    const roles = [
      ['Super administrator', 'Full platform administration, role assignment, staff invitations, security and policy settings.'],
      ['Administrator', 'Manage the course catalog, tutor accounts, learners, payments, events, content, marketing and system monitoring. Tutors manage course modules, lessons, assignments, quizzes and grading.'],
      ['Tutor', 'Manage assigned courses, lessons, resources, assessments and grading; view learners in assigned courses.'],
      ['Event manager', 'Verify tickets and manage attendance only for assigned events.'],
      ['Participant / student', 'Access own enrolments, lessons, submissions, results, certificates and account settings.'],
    ];
    $('panel').innerHTML = `<section class="panel"><div class="dashboard-section-head"><div><span class="dashboard-kicker">Access control</span><h2>Roles and permissions</h2><p class="muted">Role descriptions are a guide; database policies and authenticated server functions remain the authority for access.</p></div></div><div class="table-wrap"><table class="data"><thead><tr><th>Role</th><th>Access summary</th></tr></thead><tbody>${roles.map(([role, access]) => `<tr><td><strong>${esc(role)}</strong></td><td>${esc(access)}</td></tr>`).join('')}</tbody></table></div><div class="alert info" style="margin-top:18px">Only super administrators can assign or change staff roles. Assign the least privilege needed; a role change takes effect through backend authorization, not just sidebar visibility.</div><button class="btn btn-dark" type="button" data-v="users">${icon('users', '', 16)}Manage accounts and role assignments</button></section>`;
  }

  async function myNotifications() {
    const [{ data, error }, { data: preferences, error: preferenceError }] = await Promise.all([
      supabase.from('notifications').select('*').eq('user_id', me.id).order('created_at', { ascending: false }).limit(100),
      supabase.from('notification_preferences').select('*').eq('user_id', me.id).maybeSingle(),
    ]);
    if (error) return $('panel').innerHTML = empty('Notifications unavailable', 'We could not load your notifications. Please try again later.');
    const prefChecked = (key) => preferences?.[key] !== false ? 'checked' : '';
    const preferenceForm = preferenceError ? '<div class="alert info">Notification preferences are unavailable. Apply the learning notifications database migration to enable them.</div>' : `<form id="staffNotificationPrefsForm"><div class="notification-pref-grid"><label class="notification-pref"><input type="checkbox" name="course_updates" ${prefChecked('course_updates')}><span>Course announcements and new lessons</span></label><label class="notification-pref"><input type="checkbox" name="assignment_updates" ${prefChecked('assignment_updates')}><span>Assignment updates and grading</span></label><label class="notification-pref"><input type="checkbox" name="assessment_results" ${prefChecked('assessment_results')}><span>Quiz results</span></label><label class="notification-pref"><input type="checkbox" name="event_updates" ${prefChecked('event_updates')}><span>Event tickets and updates</span></label><label class="notification-pref"><input type="checkbox" name="general" ${prefChecked('general')}><span>Other platform notices</span></label><label class="notification-pref"><input type="checkbox" name="email_updates" ${prefChecked('email_updates')}><span>Email me these platform notifications</span></label></div><button class="btn btn-dark" type="submit">Save preferences</button></form>`;
    const unread = (data || []).filter((row) => !row.read);
    const visible = staffNotificationFilter === 'unread' ? (data || []).filter((row) => !row.read) : data || [];
    $('panel').innerHTML = `<section class="notifications-page"><header class="notifications-heading"><div><span class="eyebrow">YOUR UPDATES</span><h2>Notifications</h2><p>${unread.length ? `${unread.length} unread updates` : 'You have read all your updates.'}</p></div>${unread.length ? '<button class="btn btn-outline btn-sm" data-staff-read-all>Mark all as read</button>' : ''}</header><div class="panel"><h3>Notification preferences</h3><p class="muted">Choose which platform updates you receive in-app and by email.</p>${preferenceForm}<p class="hint">Email updates require the institute’s email delivery service to be configured.</p></div><div class="message-filters" role="group" aria-label="Notification filter"><button data-staff-notice-filter="all" class="${staffNotificationFilter === 'all' ? 'active' : ''}">All</button><button data-staff-notice-filter="unread" class="${staffNotificationFilter === 'unread' ? 'active' : ''}">Unread</button></div><div class="notification-list">${visible.map((row) => `<article class="notification-card ${row.read ? '' : 'unread'}"><span class="notification-icon">${icon('bell','',18)}</span><div class="notification-content"><div class="notification-title-row"><h3>${esc(row.title)}</h3><span class="notification-state ${row.read ? '' : 'new'}">${row.read ? 'Read' : 'New'}</span></div><p>${esc(row.body || '')}</p><time>${fmtDate(row.created_at,{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time></div><div class="notification-actions">${row.link ? `<a class="btn btn-outline btn-sm" href="${safeLink(row.link)}">Open</a>` : ''}${!row.read ? `<button class="btn btn-ghost btn-sm" data-staff-read="${row.id}">Mark read</button>` : ''}</div></article>`).join('') || '<div class="empty"><h3>No notifications in this view</h3><p>Important course and message updates will appear here.</p></div>'}</div></section>`;
    $('panel').querySelector('#staffNotificationPrefsForm')?.addEventListener('submit', async (event) => {
      event.preventDefault(); const button = event.currentTarget.querySelector('[type="submit"]'); setBusy(button,true,'Saving');
      const form = event.currentTarget; const prefs = Object.fromEntries(['course_updates','assignment_updates','assessment_results','event_updates','general','email_updates'].map((key) => [key,form.elements[key].checked]));
      const { error: saveError } = await supabase.from('notification_preferences').upsert({user_id:me.id,...prefs,updated_at:new Date().toISOString()},{onConflict:'user_id'});
      setBusy(button,false); if (saveError) toast('Could not save notification preferences. Apply the learning notifications migration first.','err'); else toast('Notification preferences saved','ok');
    });
    $('panel').querySelectorAll('[data-staff-notice-filter]').forEach((button) => button.addEventListener('click', () => { staffNotificationFilter = button.dataset.staffNoticeFilter; myNotifications(); }));
    $('panel').querySelector('[data-staff-read-all]')?.addEventListener('click', async () => { const { error: updateError } = await supabase.from('notifications').update({ read: true }).eq('user_id', me.id).eq('read', false); if (updateError) toast(updateError.message,'err'); else myNotifications(); });
    $('panel').querySelectorAll('[data-staff-read]').forEach((button) => button.addEventListener('click', async () => { const { error: updateError } = await supabase.from('notifications').update({ read: true }).eq('id',button.dataset.staffRead).eq('user_id',me.id); if (updateError) toast(updateError.message,'err'); else myNotifications(); }));
  }
  async function go(v) {
    const hashParts = String(v || '').split('?'); const requestedConversation = new URLSearchParams(hashParts[1] || '').get('conversation');
    v = v || 'dash';
    if (['staff-id','student-id-directory','staff-inbox','tutor-groups','discussions','messages'].includes(v)) v = 'dash';
    const profileView = v === 'tutor-profile' && me.role === T;
    const builderView = v === 'builder' && (me.role === T || myRank >= 3);
    const notificationsView = v === 'my-notifications';
    const communityView = v === 'community-view' && me.role === T;
    const rolesView = v === 'roles' && myRank >= 3;
    const homepageVideosView = v === 'homepage-videos' && myRank >= 2;
    const aiConfigView = v === 'ai-config' && myRank >= 2;
    const aiUsageView = v === 'ai-usage' && myRank >= 2;
    const analyticsView = v === 'analytics' && myRank >= 2;
    if (v !== 'dash' && v !== 'site' && !profileView && !builderView && !notificationsView && !communityView && !rolesView && !homepageVideosView && !aiConfigView && !aiUsageView && !analyticsView && !allowed.find(([k]) => k === v)) v = 'dash';
    if (v === 'site' && myRank < 3) v = 'dash';
    activeAdminView = v;
    document.querySelectorAll('[data-v]').forEach((b) => b.classList?.contains('side-link') && b.setAttribute('aria-current', b.dataset.v === v));
    $('panelTitle').textContent = v === 'dash' ? 'Dashboard' : v === 'site' ? 'Platform settings' : homepageVideosView ? 'Homepage videos' : analyticsView ? 'System analytics' : rolesView ? 'Roles and permissions' : profileView ? 'My tutor profile' : builderView ? 'Course builder' : notificationsView ? 'My notifications' : communityView ? 'Community groups' : aiConfigView ? 'AI configuration' : aiUsageView ? 'AI usage monitoring' : E[v].t; toggle(false);
    history.replaceState(null, '', `#${v}`);
    try { await (v === 'dash' ? dash() : v === 'site' ? site() : homepageVideosView ? homepageVideoManager({ standalone: true }) : analyticsView ? analytics() : rolesView ? roleManagement() : profileView ? tutorProfile() : builderView ? courseBuilder() : notificationsView ? myNotifications() : communityView ? communityBrowse() : aiConfigView ? aiConfiguration() : aiUsageView ? aiUsage() : list(v)); } catch (er) {
      console.error(er);
      $('panel').innerHTML = aiConfigView || aiUsageView
        ? empty('AI gateway unavailable', 'Check that the groq-ai Edge Function is deployed and allows this site origin, then try again.')
        : empty('Something went wrong', 'Refresh the page and try again.');
    }
  }
  document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (b) go(b.dataset.v); });
  addEventListener('hashchange', () => go(location.hash.slice(1)));
  go(location.hash.slice(1));
  const adminLiveChannel = supabase.channel(`admin-dashboard-live-${me.id}`, { config: { private: true } });
  ['profiles','courses','enrollments','payments','assignment_submissions','notifications','certificates'].forEach((table) => adminLiveChannel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
    if (activeAdminView === 'dash' && !adminOverviewRefresh) adminOverviewRefresh = setTimeout(() => { adminOverviewRefresh = null; go('dash'); }, 450);
    if (table === 'notifications' && activeAdminView === 'my-notifications') myNotifications();
  }));
  adminLiveChannel.subscribe();
  setInterval(() => {
    if (activeAdminView === 'analytics') go('analytics');
  }, 60_000);
}
