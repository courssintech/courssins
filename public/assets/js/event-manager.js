import { supabase, configured, requireAuth, signOut } from './supabase.js';
import { esc, fmtDate, setBusy, safeErrorText } from './ui.js';

const $ = (id) => document.getElementById(id);
const eventRows = [];
let selectedEventId = '';
let currentRoster = [];
let mediaStream = null;
let scanFrame = 0;
let detector = null;

function stopScan() {
  if (scanFrame) cancelAnimationFrame(scanFrame);
  scanFrame = 0;
  mediaStream?.getTracks().forEach((track) => track.stop());
  mediaStream = null;
  $('ticketCamera').hidden = true;
}

function rosterMarkup(rows) {
  if (!rows?.length) return '<p class="muted">No registrations for this event yet.</p>';
  return `<table class="data"><thead><tr><th>Attendee</th><th>Ticket</th><th>Status</th><th>Registered</th><th>Checked in</th></tr></thead><tbody>${rows.map((row) => `<tr><td>${esc(row.attendee_name || 'Attendee')}</td><td>${esc(row.ticket_code)}</td><td><span class="badge ${row.status === 'used' ? 'ok' : row.status === 'valid' ? 'warn' : 'err'}">${esc(row.status)}</span></td><td>${fmtDate(row.created_at)}</td><td>${row.verified_at ? fmtDate(row.verified_at,{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}) : '—'}</td></tr>`).join('')}</tbody></table>`;
}

function updateManagerStats(rows = currentRoster) {
  const stats = $('eventManagerStats');
  if (!stats) return;
  const checkedIn = rows.filter((row) => row.status === 'used').length;
  stats.hidden = false;
  stats.innerHTML = `<article class="kpi lime"><span>Assigned events</span><b>${eventRows.length}</b><small>Available to your account</small></article><article class="kpi"><span>Registrations</span><b>${rows.length}</b><small>For the selected event</small></article><article class="kpi"><span>Checked in</span><b>${checkedIn}</b><small>${rows.length ? `${Math.round(checkedIn / rows.length * 100)}% of registrations` : 'No registrations yet'}</small></article>`;
}

async function loadRoster(eventId = selectedEventId) {
  if (!eventId) { currentRoster = []; $('ticketRoster').innerHTML = '<p class="muted">No event selected.</p>'; updateManagerStats(); return; }
  const { data, error } = await supabase.rpc('get_event_ticket_roster',{p_event:eventId});
  if (error) { $('ticketRoster').innerHTML = '<p class="muted">Ticket details are unavailable. Please try again later.</p>'; return; }
  currentRoster = data || [];
  $('ticketRoster').innerHTML = rosterMarkup(currentRoster);
  updateManagerStats();
}

function selectEvent(eventId) {
  selectedEventId = eventId;
  $('assignedEventSelect').value = eventId;
  document.querySelectorAll('[data-manager-event]').forEach((button) => button.setAttribute('aria-pressed',String(button.dataset.managerEvent === eventId)));
  loadRoster(eventId);
}

async function verifyTicket(event) {
  event?.preventDefault();
  const code = $('ticketCodeInput').value.trim();
  const eventId = $('assignedEventSelect').value;
  if (!eventId || !code) return;
  selectedEventId = eventId;
  const button = $('ticketCheckinForm').querySelector('button[type="submit"]');
  setBusy(button,true,'Checking');
  const { data, error } = await supabase.rpc('check_in_event_ticket',{p_code:code,p_event:eventId});
  setBusy(button,false);
  const result = data?.[0];
  if (error || !result) { $('ticketCheckinResult').innerHTML = `<div class="alert err">${esc(safeErrorText(error?.message || 'Ticket verification failed.'))}</div>`; return; }
  const valid = result.status === 'checked_in';
  const message = valid ? 'Ticket checked in successfully.' : result.status === 'already_used' ? 'This ticket was already checked in.' : result.status === 'invalid_status' ? 'This ticket is pending or cancelled and cannot be checked in.' : 'This ticket does not match the selected event.';
  $('ticketCheckinResult').innerHTML = `<div class="alert ${valid ? 'ok' : 'err'}"><strong>${esc(message)}</strong>${result.event_title ? `<p>${esc(result.event_title)} · ${esc(result.attendee_name || '')} · ${esc(result.ticket_code)}</p>` : ''}</div>`;
  if (valid) $('ticketCodeInput').value = '';
  await loadRoster(eventId);
}

async function startScan() {
  if (!('BarcodeDetector' in window) || !navigator.mediaDevices?.getUserMedia) {
    $('eventManagerMessage').textContent = 'QR scanning is not available in this browser. Enter the printed ticket code instead.';
    return;
  }
  try {
    detector ||= new BarcodeDetector({formats:['qr_code']});
    mediaStream = await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
    const video = $('ticketCamera'); video.srcObject = mediaStream; video.hidden = false; await video.play();
    const scan = async () => {
      if (!mediaStream) return;
      try {
        const hits = await detector.detect(video);
        if (hits.length) {
          let raw = hits[0].rawValue || '';
          try { const parsed = new URL(raw); raw = parsed.searchParams.get('code') || parsed.searchParams.get('ticket') || raw; } catch { /* scanned code can be plain text */ }
          $('ticketCodeInput').value = raw.trim(); stopScan(); await verifyTicket(); return;
        }
      } catch { /* continue scanning while the camera warms up */ }
      scanFrame = requestAnimationFrame(scan);
    };
    scanFrame = requestAnimationFrame(scan);
  } catch (error) {
    stopScan();
    $('eventManagerMessage').textContent = error.name === 'NotAllowedError' ? 'Camera access was denied. Enter the ticket code manually.' : 'Could not start the camera. Enter the ticket code manually.';
  }
}

if (!configured) {
  $('eventManagerMessage').textContent = 'Connect the Supabase project to use ticket operations.';
} else {
  const me = await requireAuth(['event_manager','admin','super_admin']);
  $('eventManagerIdentity').textContent = `${me.full_name || me.email} · ${me.role.replace('_',' ')}`;
  $('eventManagerSignOut').addEventListener('click',signOut);
  $('ticketCheckinForm').addEventListener('submit',verifyTicket);
  $('startTicketScan').addEventListener('click',startScan);
  $('assignedEventSelect').addEventListener('change',(event)=>selectEvent(event.currentTarget.value));
  $('refreshRoster').addEventListener('click',()=>loadRoster());
  window.addEventListener('pagehide',stopScan);
  const {data,error}=await supabase.rpc('get_event_manager_events');
  if (error) $('eventManagerMessage').textContent='Could not load assigned events. Contact an administrator.';
  else {
    eventRows.push(...(data||[]));
    updateManagerStats();
    $('eventManagerMessage').textContent=eventRows.length ? `${eventRows.length} event${eventRows.length===1?'':'s'} available for your account.` : 'No events are assigned to your account yet.';
    $('assignedEventSelect').insertAdjacentHTML('beforeend',eventRows.map((row)=>`<option value="${esc(row.id)}">${esc(row.title)}</option>`).join(''));
    $('assignedEvents').innerHTML=eventRows.map((row)=>`<article class="list-item"><div class="grow"><h3>${esc(row.title)}</h3><p class="muted">${fmtDate(row.starts_at,{weekday:'short',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})} · ${row.location_type==='virtual'?'Online':'In person'} · ${esc(row.location||'Location not set')}</p></div><button type="button" class="btn btn-dark btn-sm" data-manager-event="${esc(row.id)}" aria-pressed="false">Open event</button></article>`).join('') || '<p class="muted">Ask an administrator to assign an event to your account.</p>';
    $('assignedEvents').addEventListener('click',(event)=>{const button=event.target.closest('[data-manager-event]');if(button)selectEvent(button.dataset.managerEvent);});
    const params=new URLSearchParams(location.search); const requested=params.get('event'); const initial=eventRows.some((row)=>row.id===requested)?requested:eventRows[0]?.id;
    if(initial) selectEvent(initial);
    const code=params.get('code'); if(code){$('ticketCodeInput').value=code;if(initial) await verifyTicket();}
  }
}
