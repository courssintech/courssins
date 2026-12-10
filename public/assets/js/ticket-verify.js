// Ticket check-in is restricted to event managers assigned to the event.
const params = new URLSearchParams(location.search);
const target = new URLSearchParams();
for (const key of ['event','code']) {
  const value = params.get(key);
  if (value) target.set(key,value);
}
location.replace(`event-manager.html${target.size ? `?${target}` : ''}`);
