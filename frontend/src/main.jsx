import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, ArrowDownUp, BarChart3, CalendarDays, Check, ChevronDown, CircleHelp,
  Clock3, Compass, DoorOpen, Edit3, Filter, GraduationCap, MapPin, Plus,
  Search, ShieldCheck, Sparkles, Ticket, Trash2, Users, X, LayoutDashboard,
  UserRound, Building2, ArrowLeft, ExternalLink,
} from 'lucide-react';
import { api, getApiConfigurationError, setAccessToken } from './api';
import { supabase, supabaseConfigError } from './supabase';
import './style.css';

const startupConfigError = [supabaseConfigError, getApiConfigurationError()].filter(Boolean).join(' ');

const eventTitle = event => event.title || event.name || event.event_name || 'Untitled event';
const eventDate = event => event.event_date || event.date || event.starts_at || '';
const eventVenue = event => event.venue || event.location || 'Venue to be announced';
const countFor = event => Number(event.registration_count ?? event.registrations_count ?? 0);
const isClosed = event => event.status === 'closed' || event.is_closed === true || event.closed === true;
const dateLabel = value => {
  if (!value) return 'Date to be announced';
  const date = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.valueOf()) ? String(value) : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};
const initials = value => (value || 'Campus').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('');
const capacityLeft = event => Math.max(0, Number(event.capacity || 0) - countFor(event));

function App() {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authStatus, setAuthStatus] = useState(startupConfigError ? 'config-error' : 'loading');
  const [authError, setAuthError] = useState('');
  const authRevision = useRef(0);
  useEffect(() => {
    if (startupConfigError || !supabase) return undefined;
    let alive = true;
    const resolve = async nextSession => {
      const revision = ++authRevision.current;
      if (!alive) return;
      setSession(nextSession || null);
      setAccessToken(nextSession?.access_token);
      setProfile(null);
      if (!nextSession) { if (alive) setAuthStatus('signed-out'); return; }
      setAuthStatus('loading');
      try {
        let current;
        try { current = await api.me(); }
        catch (error) {
          if (error.status !== 404 && error.status !== 403) throw error;
          current = await api.provisionProfile();
        }
        if (alive && revision === authRevision.current) { setProfile(current); setAuthStatus('ready'); setAuthError(''); }
      } catch (error) {
        if (alive && revision === authRevision.current) { setAuthError(error.message || 'Could not load your CampusConnect profile.'); setAuthStatus('blocked'); }
      }
    };
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => { queueMicrotask(() => resolve(next)); });
    return () => { alive = false; authRevision.current += 1; listener.subscription.unsubscribe(); };
  }, []);
  if (authStatus === 'loading') return <div className="auth-screen"><div className="auth-card">Loading secure session…</div></div>;
  if (startupConfigError) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark"><Activity size={20}/></div><h1>CampusConnect setup needed</h1><p>{startupConfigError}</p></div></div>;
  if (!session || authStatus === 'signed-out') return <AuthScreen error={authError} onSignedIn={next => { setSession(next); setAccessToken(next?.access_token); }}/>
  if (authStatus === 'blocked') return <div className="auth-screen"><div className="auth-card"><h1>CampusConnect access needs attention</h1><p>{authError}</p><button className="primary-button" onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>;
  if (!profile) return <div className="auth-screen"><div className="auth-card">Loading your profile…</div></div>;
  return <Workspace profile={profile} signOut={() => { setAccessToken(null); return supabase.auth.signOut(); }}/>;
}

function AuthScreen({ error, onSignedIn }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const submit = async event => {
    event.preventDefault(); if (busy) return;
    setBusy(true); setMessage('');
    try {
      const result = mode === 'login'
        ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
        : await supabase.auth.signUp({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (result.data.session) onSignedIn(result.data.session);
      else setMessage('Check your email to confirm your account, then sign in.');
    } catch (cause) { setMessage(cause.message || 'Authentication failed.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-screen"><form className="auth-card" onSubmit={submit}><div className="brand-mark"><Activity size={20}/></div><h1>CampusConnect</h1><p>{mode === 'login' ? 'Sign in to your campus workspace.' : 'Create a student account. Organizer and admin roles require campus approval.'}</p>{(message || error) && <div className="alert error">{message || error}</div>}<label className="field">University email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)}/></label><label className="field">Password<input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength="8" required value={password} onChange={e => setPassword(e.target.value)}/></label><button className="primary-button" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button><button className="text-button" type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setMessage(''); }}>{mode === 'login' ? 'New student? Create an account' : 'Already registered? Sign in'}</button></form></div>;
}

function Workspace({ profile, signOut }) {
  const role = profile.role;
  const [page, setPage] = useState(() => localStorage.getItem('campusconnect.page') || 'Dashboard');
  const [events, setEvents] = useState([]);
  const [registrations, setRegistrations] = useState([]);
  const [participants, setParticipants] = useState([]);
  const [participantEvent, setParticipantEvent] = useState('All events');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [sort, setSort] = useState('soonest');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const userId = profile.id;
  const organizerId = profile.id;
  const [showUser, setShowUser] = useState(false);
  const [modal, setModal] = useState(null);
  const [selected, setSelected] = useState(null);
  const eventSubmissionInFlight = useRef(false);
  const [form, setForm] = useState({ title: '', description: '', category: 'Technology', event_date: '', start_time: '', end_time: '', venue: '', capacity: 100 });

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const rows = role === 'organizer' ? await api.myEvents() : await api.events();
      setEvents(Array.isArray(rows) ? rows : []);
      if (role === 'student') setRegistrations(await api.myRegistrations());
      else setRegistrations([]);
      setError('');
    } catch (exception) {
      setError(exception.message || 'Could not load campus events. Check your connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [role]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => refresh(true), 12000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => { localStorage.setItem('campusconnect.page', page); }, [page]);
  useEffect(() => {
    if (!notice) return undefined;
    const timer = window.setTimeout(() => setNotice(''), 3600);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const registeredIds = useMemo(() => new Set(registrations.map(registration => String(registration.event_id ?? registration.events?.id))), [registrations]);
  const mine = events;
  const ownRegistrationCount = event => Math.max(countFor(event), registrations.filter(registration => String(registration.event_id ?? registration.events?.id) === String(event.id)).length);
  const categories = useMemo(() => ['All', ...new Set(events.map(event => event.category).filter(Boolean))], [events]);
  const allRegistrationsCount = events.reduce((total, event) => total + countFor(event), 0);
  const openEvents = events.filter(event => !isClosed(event) && capacityLeft(event) > 0);
  const organizerRegistrationCount = mine.reduce((total, event) => total + countFor(event), 0);
  const roleLabels = { student: 'Student', organizer: 'Organizer', admin: 'Admin' };

  const filteredEvents = useMemo(() => {
    const source = role === 'organizer' ? mine : events;
    const text = query.trim().toLowerCase();
    const rows = source.filter(event => {
      const searchable = [eventTitle(event), event.description, event.category, eventVenue(event)].join(' ').toLowerCase();
      return (!text || searchable.includes(text)) && (category === 'All' || (event.category || 'Other') === category) && (page !== 'My Events' || registeredIds.has(String(event.id)));
    });
    return rows.sort((a, b) => sort === 'available'
      ? capacityLeft(a) - capacityLeft(b)
      : String(eventDate(a)).localeCompare(String(eventDate(b))));
  }, [role, mine, events, query, category, page, registeredIds, sort]);

  const navigate = nextPage => {
    setPage(nextPage);
    setQuery('');
    setCategory('All');
    setShowUser(false);
  };
  const openCreate = (event = null) => {
    setSelected(event);
    setForm(event ? {
      title: eventTitle(event), description: event.description || '', category: event.category || 'Technology',
      event_date: String(eventDate(event)).slice(0, 10), start_time: event.start_time || '', end_time: event.end_time || '',
      venue: eventVenue(event), capacity: event.capacity ?? 100,
    } : { title: '', description: '', category: 'Technology', event_date: '', start_time: '', end_time: '', venue: '', capacity: 100 });
    navigate('Create Event');
  };
  const saveEvent = async submitted => {
    submitted.preventDefault();
    if (eventSubmissionInFlight.current) return;
    eventSubmissionInFlight.current = true;
    setBusy('event');
    setError('');
    setNotice('');
    try {
      const capacity = Number(form.capacity);
      if (!form.title.trim() || !form.description.trim() || !form.category.trim() || !form.event_date || !form.venue.trim()) {
        throw new Error('Complete the event name, description, category, date, and venue before submitting.');
      }
      if (!Number.isInteger(capacity) || capacity < 1) throw new Error('Maximum participants must be a whole number greater than zero.');
      const payload = {
        ...form,
        title: form.title.trim(),
        description: form.description.trim(),
        category: form.category.trim(),
        venue: form.venue.trim(),
        start_time: form.start_time || null,
        end_time: form.end_time || null,
        capacity,
      };
      if (selected) await api.updateEvent(selected.id, payload);
      else await api.createEvent(payload);
      setNotice(selected ? 'Event updated successfully.' : 'Event created successfully.');
      setSelected(null);
      navigate('Manage Events');
      await refresh(true);
    } catch (exception) {
      setError(exception.message || 'Could not save this event.');
    } finally {
      eventSubmissionInFlight.current = false;
      setBusy('');
    }
  };
  const register = async event => {
    setBusy(String(event.id));
    setError('');
    try {
      await api.register(event.id);
      setNotice('Your registration is confirmed');
      await refresh(true);
    } catch (exception) {
      setError(exception.message || 'Could not register for this event.');
    } finally { setBusy(''); }
  };
  const deregister = async event => {
    const registration = registrations.find(row => String(row.event_id ?? row.events?.id) === String(event.id));
    if (!registration || !window.confirm(`Cancel your registration for “${eventTitle(event)}”?`)) return;
    setBusy(String(event.id));
    setError('');
    try {
      await api.deregister(registration.id);
      setNotice('Registration cancelled');
      await refresh(true);
    } catch (exception) {
      setError(exception.message || 'Could not cancel this registration.');
    } finally { setBusy(''); }
  };
  const toggleClosed = async event => {
    setBusy(String(event.id));
    setError('');
    try {
      await api.updateEvent(event.id, { status: isClosed(event) ? 'open' : 'closed' });
      setNotice(isClosed(event) ? 'Registration reopened' : 'Registration closed');
      await refresh(true);
    } catch (exception) { setError(exception.message || 'Could not update registration status.'); }
    finally { setBusy(''); }
  };
  const deleteEvent = async event => {
    if (!window.confirm(`Delete “${eventTitle(event)}”? Its registrations may also be removed.`)) return;
    setBusy(String(event.id));
    setError('');
    try {
      await api.deleteEvent(event.id);
      setNotice('Event deleted');
      await refresh(true);
    } catch (exception) { setError(exception.message || 'Could not delete this event.'); }
    finally { setBusy(''); }
  };
  const loadParticipants = async event => {
    setSelected(event);
    setParticipants([]);
    setModal('people');
    setBusy('people');
    try { setParticipants(await api.participants(event.id)); }
    catch (exception) { setError(exception.message || 'Could not load registrations.'); }
    finally { setBusy(''); }
  };
  const showParticipantPage = async () => {
    setBusy('participants');
    setError('');
    try {
      const results = await Promise.all(mine.map(async event => {
        const rows = await api.participants(event.id);
        return rows.map(row => ({ ...row, event }));
      }));
      setParticipants(results.flat());
    } catch (exception) { setError(exception.message || 'Could not load event participants.'); }
    finally { setBusy(''); }
  };
  useEffect(() => {
    if (role === 'organizer' && page === 'Participants') showParticipantPage();
    // The current event list and organizer selection determine this view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, page, events, organizerId]);

  const switchMenu = <div className="switch-pop"><small>SECURE ACCOUNT</small><p>{profile.email}</p><p>{roleLabels[role]} workspace</p><button onClick={signOut}><DoorOpen size={17}/>Sign out</button></div>;
  const navItems = role === 'student'
    ? [['Dashboard', LayoutDashboard], ['Explore Events', Compass], ['My Events', Ticket]]
    : role === 'organizer'
      ? [['Dashboard', LayoutDashboard], ['Create Event', Plus], ['Manage Events', CalendarDays], ['Participants', Users]]
      : [['Dashboard', LayoutDashboard], ['Manage Events', CalendarDays], ['Students', GraduationCap], ['Organizers', Building2], ['Analytics', BarChart3]];

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Activity size={20}/></div><span>CampusConnect</span></div>
      <div className="campus-chip"><div className="campus-emblem">C</div><div><b>Campus workspace</b><small>Events and registration</small></div><ChevronDown size={15}/></div>
      <div className="side-label">{role === 'student' ? 'STUDENT PORTAL' : role === 'organizer' ? 'ORGANIZER STUDIO' : 'ADMIN CONSOLE'}</div>
      <nav>{navItems.map(([name, Icon]) => <button key={name} className={`nav-item ${page === name ? 'active' : ''}`} onClick={() => name === 'Create Event' ? openCreate() : navigate(name)}><Icon size={17}/>{name}{name === 'My Events' && registrations.length > 0 && <span className="nav-count">{registrations.length}</span>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><CircleHelp size={16}/></div><b>Need a hand?</b><p>Explore campus events and manage your workspace.</p><button onClick={() => setNotice('Help information is not available in the current API.')}>Help center <ExternalLink size={12}/></button></div><div className="user-mini"><div className="avatar"><UserRound size={15}/></div><div><b>{profile.email}</b><small>{roleLabels[role]} workspace</small></div><button aria-label="Account settings" onClick={() => setShowUser(value => !value)}>•••</button></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="crumb"><span>CampusConnect</span><span className="crumb-slash">/</span><b>{page}</b></div><div className="top-actions"><span className="live"><i/>Live updates</span><button className="switcher" onClick={() => setShowUser(value => !value)}><span className="switch-icon">{role === 'student' ? <GraduationCap size={15}/> : role === 'organizer' ? <ShieldCheck size={15}/> : <Building2 size={15}/>}</span>Role: {roleLabels[role]}<ChevronDown size={14}/></button><div className="avatar top-avatar"><UserRound size={15}/></div></div>{showUser && switchMenu}</header>
      <div className="content">
        {error && <div className="alert error"><span>{error}</span><button aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}
        {notice && <div className="alert success"><Check size={16}/>{notice}<button aria-label="Dismiss message" onClick={() => setNotice('')}><X size={16}/></button></div>}
        {loading ? <div className="loading page-loading"><span className="spinner"/>Loading live campus data…</div> : <>
          {role === 'student' && page === 'Dashboard' && <StudentDashboard events={events} registrations={registrations} registeredIds={registeredIds} countForStudent={ownRegistrationCount} setPage={navigate} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'student' && page === 'Explore Events' && <EventExplorer events={filteredEvents} allCount={events.length} categories={categories} category={category} setCategory={setCategory} query={query} setQuery={setQuery} sort={sort} setSort={setSort} registeredIds={registeredIds} userId={userId} busy={busy} register={register} deregister={deregister} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'student' && page === 'My Events' && <StudentRegistrations registrations={registrations} userId={userId} setPage={navigate} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'organizer' && page === 'Dashboard' && <OrganizerDashboard events={mine} totalRegistrations={organizerRegistrationCount} setPage={navigate} loadParticipants={loadParticipants} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'organizer' && page === 'Manage Events' && <ManageEvents events={filteredEvents} query={query} setQuery={setQuery} busy={busy} openCreate={openCreate} toggleClosed={toggleClosed} deleteEvent={deleteEvent} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'organizer' && page === 'Create Event' && <EventForm form={form} setForm={setForm} saveEvent={saveEvent} busy={busy} selected={selected} cancel={() => { setSelected(null); navigate('Manage Events'); }} />}
          {role === 'organizer' && page === 'Participants' && <ParticipantPage participants={participants} events={mine} selectedEvent={participantEvent} setSelectedEvent={setParticipantEvent} busy={busy === 'participants'} />}
          {role === 'admin' && page === 'Dashboard' && <AdminDashboard events={events} allRegistrationsCount={allRegistrationsCount} setPage={navigate} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'admin' && page === 'Manage Events' && <AdminEventPage events={filteredEvents} query={query} setQuery={setQuery} openDetails={event => { setSelected(event); setModal('details'); }} />}
          {role === 'admin' && (page === 'Students' || page === 'Organizers') && <UnavailableDirectory type={page.toLowerCase()} />}
          {role === 'admin' && page === 'Analytics' && <AdminAnalytics events={events} allRegistrationsCount={allRegistrationsCount} />}
        </>}
        <footer><span>© {new Date().getFullYear()} CampusConnect</span><span>Made for campus life <span className="footer-heart">✦</span></span><span>Connected to the campus events API</span></footer>
      </div>
    </main>

    {modal === 'details' && selected && <EventDetails event={selected} registered={registeredIds.has(String(selected.id))} userId={userId} busy={busy === String(selected.id)} registrationCount={role === 'student' ? ownRegistrationCount(selected) : countFor(selected)} close={() => setModal(null)} register={register} deregister={deregister} role={role}/>}
    {modal === 'people' && selected && <PeopleModal event={selected} people={participants} busy={busy === 'people'} close={() => setModal(null)} />}
  </div>;
}

function StatCard({ label, value, detail, Icon, tone = 'lilac' }) {
  return <div className="data-stat"><span className={`tiny-icon ${tone}`}><Icon size={16}/></span><small>{label}</small><strong>{value}</strong>{detail && <span className="stat-note">{detail}</span>}</div>;
}

function EventCard({ event, registered, userId, busy, register, deregister, openDetails }) {
  const count = countFor(event);
  const capacity = Number(event.capacity || 0);
  const full = capacity > 0 && capacityLeft(event) === 0;
  return <article className="stitch-event-card">
    <button className={`event-art art-${String(event.category || 'campus').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} onClick={() => openDetails(event)} aria-label={`View ${eventTitle(event)} details`}><span>{event.category || 'Campus event'}</span><CalendarDays size={36}/></button>
    <div className="stitch-card-content"><div className="stitch-card-top"><span className="category-tag">{event.category || 'Campus'}</span><span className="mono">{capacity ? `${count} / ${capacity}` : `${count} registered`}</span></div><h3>{eventTitle(event)}</h3><p className="stitch-event-meta">{dateLabel(eventDate(event))} · {event.start_time ? String(event.start_time).slice(0, 5) : 'Time TBA'} · {eventVenue(event)}</p><p className="stitch-event-description">{event.description || 'Event details are available from the organizer.'}</p><div className="stitch-card-bottom"><span className={isClosed(event) || full ? 'closed-text' : 'open-text'}>{isClosed(event) ? 'Registration closed' : full ? 'At capacity' : `${capacityLeft(event)} seats available`}</span><button className="primary-button compact-button" onClick={() => openDetails(event)}>View details</button></div>
      {userId && <button className={`join-button card-register ${registered ? 'joined' : ''}`} disabled={busy || (!registered && (isClosed(event) || full))} onClick={() => registered ? deregister(event) : register(event)}>{busy ? <span className="spinner small"/> : registered ? 'Registered · Cancel' : isClosed(event) || full ? 'Unavailable' : 'Register'}</button>}
    </div>
  </article>;
}

function StudentDashboard({ events, registrations, registeredIds, countForStudent, setPage, openDetails }) {
  const upcoming = [...events].sort((a, b) => String(eventDate(a)).localeCompare(String(eventDate(b)))).slice(0, 6);
  return <>
    <section className="stitch-welcome"><div><div className="eyebrow"><Sparkles size={14}/> STUDENT PORTAL</div><h1>Welcome to CampusConnect</h1><p>Discover what’s happening on your campus.</p></div><button className="primary-button" onClick={() => setPage('Explore Events')}><Compass size={16}/>Explore all events</button></section>
    <div className="stitch-stats three"><StatCard label="Available events" value={events.length} Icon={CalendarDays}/><StatCard label="Open for registration" value={events.filter(event => !isClosed(event) && capacityLeft(event) > 0).length} Icon={Activity} tone="mint"/><StatCard label="Your registrations" value={registrations.length} Icon={Ticket} tone="sky"/></div>
    <section className="stitch-section"><div className="stitch-section-heading"><div><div className="eyebrow muted">DISCOVER SOMETHING NEW</div><h2>Upcoming campus events</h2></div><button className="text-button" onClick={() => setPage('Explore Events')}>View all <ExternalLink size={13}/></button></div><div className="stitch-event-grid">{upcoming.map(event => <EventCard key={event.id} event={event} registered={registeredIds.has(String(event.id))} openDetails={openDetails}/>)}</div>{events.length === 0 && <EmptyState title="No events published yet" text="Events will appear here once organizers publish them."/>}</section>
    <section className="stitch-section"><div className="stitch-section-heading"><div><div className="eyebrow muted">YOUR SCHEDULE</div><h2>My registered events</h2></div><button className="text-button" onClick={() => setPage('My Events')}>View registrations <ExternalLink size={13}/></button></div><RegistrationTable registrations={registrations.slice(0, 5)} countForStudent={countForStudent} openDetails={openDetails}/></section>
  </>;
}

function EventExplorer({ events, allCount, categories, category, setCategory, query, setQuery, sort, setSort, registeredIds, userId, busy, register, deregister, openDetails }) {
  return <>
    <section className="page-intro"><div><div className="eyebrow muted">STUDENT PORTAL</div><h1>Explore campus events</h1><p>Filter by category, date, or availability across campus.</p></div><label className="sort-control">Sort by <span className="select-wrap"><ArrowDownUp size={14}/><select value={sort} onChange={event => setSort(event.target.value)}><option value="soonest">Soonest date</option><option value="available">Most available</option></select></span></label></section>
    <div className="explore-toolbar"><label className="search-box"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search events, clubs, or venues…"/></label><div className="category-pills">{categories.map(value => <button key={value} className={category === value ? 'selected' : ''} onClick={() => setCategory(value)}>{value === 'All' ? `All categories (${allCount})` : value}</button>)}</div><span className="mono showing-count">Showing {events.length} events</span></div>
    {events.length ? <div className="stitch-event-grid">{events.map(event => <EventCard key={event.id} event={event} registered={registeredIds.has(String(event.id))} userId={userId} busy={busy === String(event.id)} register={register} deregister={deregister} openDetails={openDetails}/>)}</div> : <EmptyState title="No events match these filters" text="Try another search or category, or check back later."/>}
  </>;
}

function RegistrationTable({ registrations, countForStudent, openDetails }) {
  if (!registrations.length) return <EmptyState title="No registrations yet" text="Registered events will show up here." compact/>;
  return <div className="table-wrap"><table><thead><tr><th>Event</th><th>Date & time</th><th>Venue</th><th>Status</th><th>Action</th></tr></thead><tbody>{registrations.map(registration => {
    const event = registration.events || registration.event || {};
    return <tr key={registration.id}><td><strong>{eventTitle(event)}</strong></td><td className="mono">{dateLabel(eventDate(event))}{event.start_time ? ` · ${String(event.start_time).slice(0, 5)}` : ''}</td><td>{eventVenue(event)}</td><td><span className="table-badge success">Confirmed</span></td><td><button className="table-action" onClick={() => openDetails(event)}>View details</button></td></tr>;
  })}</tbody></table></div>;
}

function StudentRegistrations({ registrations, userId, setPage, openDetails }) {
  return <><section className="page-intro"><div><div className="eyebrow muted">STUDENT PORTAL</div><h1>My registered events</h1><p>Review your event schedule and registration status.</p></div><button className="primary-button" onClick={() => setPage('Explore Events')}><Compass size={15}/>Explore events</button></section><RegistrationTable registrations={registrations} openDetails={openDetails}/></>;
}

function OrganizerDashboard({ events, totalRegistrations, setPage, loadParticipants, openDetails }) {
  const open = events.filter(event => !isClosed(event) && capacityLeft(event) > 0).length;
  return <><section className="stitch-welcome"><div><div className="eyebrow"><span className="eyebrow-line"/> ORGANIZER STUDIO</div><h1>Welcome back, Organizer</h1><p>Track registrations, publish events, and manage your campus schedule.</p></div><button className="primary-button" onClick={() => setPage('Create Event')}><Plus size={16}/>Create event</button></section>
    <div className="stitch-stats two"><StatCard label="Events created" value={events.length} Icon={CalendarDays}/><StatCard label="Total participants" value={totalRegistrations.toLocaleString()} Icon={Users} tone="sky"/><StatCard label="Open events" value={open} Icon={Activity} tone="mint"/><StatCard label="Available seats" value={events.reduce((sum, event) => sum + capacityLeft(event), 0).toLocaleString()} Icon={Ticket} tone="peach"/></div>
    <section className="stitch-section"><div className="stitch-section-heading"><div><div className="eyebrow muted">YOUR PROGRAMMING</div><h2>Active and upcoming events</h2></div><button className="text-button" onClick={() => setPage('Manage Events')}>Manage all events <ExternalLink size={13}/></button></div><EventManagementTable events={events.slice(0, 8)} openDetails={openDetails} loadParticipants={loadParticipants} dashboard/></section>
    {!events.length && <EmptyState title="No events found for this organizer" text="Create an event to start publishing and tracking registrations."/>}
  </>;
}

function EventManagementTable({ events, openDetails, loadParticipants, openCreate, toggleClosed, deleteEvent, busy, admin = false, dashboard = false }) {
  if (!events.length) return <EmptyState title="No events to show" text="Events connected to this workspace will appear here." compact/>;
  return <div className="table-wrap"><table><thead><tr><th>Event</th><th>Category</th><th>Date & venue</th><th>Registrations</th><th>Status</th><th>Actions</th></tr></thead><tbody>{events.map(event => <tr key={event.id}><td><strong>{eventTitle(event)}</strong></td><td>{event.category || 'Campus'}</td><td>{dateLabel(eventDate(event))} · {eventVenue(event)}</td><td className="mono">{countFor(event)}{event.capacity ? ` / ${event.capacity}` : ''}</td><td><span className={`table-badge ${isClosed(event) ? 'neutral' : 'info'}`}>{isClosed(event) ? 'Closed' : capacityLeft(event) ? 'Open' : 'Full'}</span></td><td><div className="row-actions"><button className="table-action" onClick={() => openDetails(event)}>View</button>{!admin && !dashboard && <><button className="table-action" onClick={() => openCreate(event)}>Edit</button><button className="table-action" disabled={busy === String(event.id)} onClick={() => toggleClosed(event)}>{isClosed(event) ? 'Reopen' : 'Close'}</button><button className="table-action danger-text" disabled={busy === String(event.id)} onClick={() => deleteEvent(event)}>Delete</button></>}{!admin && loadParticipants && <button className="table-action" onClick={() => loadParticipants(event)}>Participants</button>}</div></td></tr>)}</tbody></table></div>;
}

function ManageEvents({ events, query, setQuery, busy, openCreate, toggleClosed, deleteEvent, openDetails }) {
  return <><section className="page-intro"><div><div className="eyebrow muted">ORGANIZER STUDIO</div><h1>All created events</h1><p>Monitor registration counts, edit event details, or close registration.</p></div><button className="primary-button" onClick={() => openCreate()}><Plus size={16}/>Create event</button></section><label className="search-box table-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search your events…"/></label><EventManagementTable events={events} openDetails={openDetails} openCreate={openCreate} toggleClosed={toggleClosed} deleteEvent={deleteEvent} busy={busy}/></>;
}

function EventForm({ form, setForm, saveEvent, busy, selected, cancel }) {
  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  return <><section className="page-intro"><div><div className="eyebrow muted">ORGANIZER STUDIO</div><h1>{selected ? 'Edit campus event' : 'Publish a campus event'}</h1><p>Fill in the schedule, venue, and capacity details to make this event visible to students.</p></div></section><form className="stitch-form" noValidate onSubmit={saveEvent}>
    <label className="field full">Event name<input required maxLength="120" value={form.title} onChange={event => update('title', event.target.value)} placeholder="e.g. Annual Tech Fest"/></label>
    <label className="field full">Event description<textarea required rows="4" value={form.description} onChange={event => update('description', event.target.value)} placeholder="Describe the event and what students can expect…"/></label>
    <div className="field-row"><label className="field">Event category<input list="campus-event-categories" value={form.category} onChange={event => update('category', event.target.value)} required/><datalist id="campus-event-categories"><option value="Technology"/><option value="Workshop"/><option value="Coding"/><option value="Cultural"/><option value="Sports"/></datalist></label><label className="field">Event date<input type="date" required value={form.event_date} onChange={event => update('event_date', event.target.value)}/></label></div>
    <div className="field-row"><label className="field">Start time<input type="time" value={form.start_time} onChange={event => update('start_time', event.target.value)}/></label><label className="field">End time<input type="time" value={form.end_time} onChange={event => update('end_time', event.target.value)}/></label></div>
    <div className="field-row"><label className="field">Venue<input required value={form.venue} onChange={event => update('venue', event.target.value)} placeholder="e.g. Main Auditorium, North Campus"/></label><label className="field">Maximum participants<input type="number" min="1" required value={form.capacity} onChange={event => update('capacity', event.target.value)}/></label></div>
    <div className="form-note"><CalendarDays size={16}/> Event changes are saved to the existing CampusConnect API.</div>
    <div className="form-actions"><button type="button" className="secondary-button" onClick={cancel}>Cancel</button><button type="submit" className="primary-button" disabled={busy === 'event'}>{busy === 'event' ? <><span className="spinner small"/>{selected ? 'Saving event…' : 'Creating event…'}</> : <><Plus size={15}/>{selected ? 'Save changes' : 'Create event'}</>}</button></div>
  </form></>;
}

function ParticipantPage({ participants, events, selectedEvent, setSelectedEvent, busy }) {
  const [query, setQuery] = useState('');
  const rows = participants.filter(row => {
    const student = row.users || row.user || {};
    const text = [student.name, student.full_name, student.email, eventTitle(row.event || {})].join(' ').toLowerCase();
    return (selectedEvent === 'All events' || String(row.event_id) === selectedEvent) && text.includes(query.toLowerCase());
  });
  return <><section className="page-intro"><div><div className="eyebrow muted">ORGANIZER STUDIO</div><h1>Event-wise participants</h1><p>Search registered students and review event registrations.</p></div><div className="participant-total"><small>Total participants</small><strong>{participants.length}</strong></div></section><div className="explore-toolbar participant-toolbar"><label className="search-box"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search by student name or university email…"/></label><label className="select-wrap"><Filter size={14}/><select value={selectedEvent} onChange={event => setSelectedEvent(event.target.value)}><option>All events</option>{events.map(event => <option value={String(event.id)} key={event.id}>{eventTitle(event)}</option>)}</select></label></div>
    {busy ? <div className="loading"><span className="spinner"/>Loading participant records…</div> : rows.length ? <div className="table-wrap"><table><thead><tr><th>Student</th><th>Student email</th><th>Event</th><th>Registration date</th><th>Status</th></tr></thead><tbody>{rows.map((row, index) => { const student = row.users || row.user || {}; return <tr key={row.id || index}><td><strong>{student.name || student.full_name || 'Student'}</strong></td><td>{student.email || 'Email unavailable'}</td><td>{eventTitle(row.event || {})}</td><td className="mono">{row.created_at ? dateLabel(row.created_at) : 'Recorded'}</td><td><span className="table-badge success">Registered</span></td></tr>; })}</tbody></table></div> : <EmptyState title={participants.length ? 'No participants match your search' : 'No participant records available'} text={participants.length ? 'Try another name, email, or event.' : 'Participant records will appear when students register for your events.'}/>}</>;
}

function AdminDashboard({ events, allRegistrationsCount, setPage, openDetails }) {
  const topEvents = [...events].sort((a, b) => countFor(b) - countFor(a)).slice(0, 5);
  return <><section className="stitch-welcome"><div><div className="eyebrow"><ShieldCheck size={14}/> ADMIN CONSOLE</div><h1>CampusConnect admin overview</h1><p>Review campus-wide events and registration activity.</p></div><button className="primary-button" onClick={() => setPage('Analytics')}><BarChart3 size={16}/>View analytics</button></section><div className="stitch-stats four"><StatCard label="Total events" value={events.length} Icon={CalendarDays}/><StatCard label="Total registrations" value={allRegistrationsCount.toLocaleString()} Icon={Users} tone="sky"/><StatCard label="Open events" value={events.filter(event => !isClosed(event) && capacityLeft(event) > 0).length} Icon={Activity} tone="mint"/><StatCard label="Seats available" value={events.reduce((sum, event) => sum + capacityLeft(event), 0).toLocaleString()} Icon={Ticket} tone="peach"/></div><div className="admin-overview-grid"><section className="stitch-panel"><div className="stitch-section-heading"><div><h2>Top events by registration</h2><p>Counts returned by the events API</p></div></div><EventManagementTable events={topEvents} openDetails={openDetails} admin/></section><section className="stitch-panel"><div className="stitch-section-heading"><div><h2>Platform activity</h2><p>Current event status</p></div></div>{events.length ? <div className="activity-list">{[...events].sort((a, b) => countFor(b) - countFor(a)).slice(0, 5).map(event => <button key={event.id} onClick={() => openDetails(event)}><b>{eventTitle(event)}</b><span>{countFor(event)} registrations · {capacityLeft(event)} seats available</span></button>)}</div> : <EmptyState title="No event activity" text="Event activity will appear here when data is available." compact/>}</section></div><div className="api-limitation"><Users size={16}/> Student and organizer directory totals are not available from the current API.</div></>;
}

function AdminEventPage({ events, query, setQuery, openDetails }) {
  return <><section className="page-intro"><div><div className="eyebrow muted">ADMIN CONSOLE</div><h1>Campus events</h1><p>Browse all events and review live registration and capacity totals.</p></div></section><label className="search-box table-search"><Search size={16}/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search events, categories, and venues…"/></label><EventManagementTable events={events} openDetails={openDetails} admin/></>;
}

function UnavailableDirectory({ type }) {
  const title = type === 'students' ? 'Student directory' : 'Organizer directory';
  return <><section className="page-intro"><div><div className="eyebrow muted">ADMIN CONSOLE</div><h1>{title}</h1><p>Directory information for campus workspaces.</p></div></section><div className="api-limitation large"><Users size={20}/><div><b>This directory is not available through the current API.</b><p>No student or organizer list endpoint is configured. This page does not display sample or invented records.</p></div></div></>;
}

function AdminAnalytics({ events, allRegistrationsCount }) {
  const categories = [...events.reduce((map, event) => map.set(event.category || 'Other', (map.get(event.category || 'Other') || 0) + countFor(event)), new Map())].sort((a, b) => b[1] - a[1]);
  const totalCapacity = events.reduce((sum, event) => sum + Number(event.capacity || 0), 0);
  const fillRate = totalCapacity ? Math.round((allRegistrationsCount / totalCapacity) * 1000) / 10 : 0;
  const topEvents = [...events].sort((a, b) => countFor(b) - countFor(a)).slice(0, 8);
  const maxCategory = Math.max(1, ...categories.map(([, count]) => count));
  return <><section className="page-intro"><div><div className="eyebrow muted">ADMIN CONSOLE</div><h1>Campus engagement and capacity analytics</h1><p>Live registration totals, category demand, and event fill rates from the current API.</p></div></section><div className="stitch-stats three"><StatCard label="Average capacity fill" value={`${fillRate}%`} Icon={Activity} tone="mint"/><StatCard label="Total registrations" value={allRegistrationsCount.toLocaleString()} Icon={Users} tone="sky"/><StatCard label="Most active category" value={categories[0]?.[0] || 'No data'} Icon={BarChart3}/></div><div className="admin-overview-grid"><section className="stitch-panel"><div className="stitch-section-heading"><h2>Registrations by category</h2></div>{categories.length ? <div className="category-chart">{categories.map(([name, count], index) => <div className="category-bar-row" key={name}><div><b>{name}</b><span className="mono">{count.toLocaleString()} · {allRegistrationsCount ? Math.round(count / allRegistrationsCount * 100) : 0}%</span></div><span className={`bar-track tone-${index % 4}`}><i style={{ width: `${count / maxCategory * 100}%` }}/></span></div>)}</div> : <EmptyState title="No category data" text="Registration analytics will appear when event data is available." compact/>}</section><section className="stitch-panel"><div className="stitch-section-heading"><h2>Top events by registration</h2></div>{topEvents.length ? <div className="table-wrap no-border"><table><thead><tr><th>Event</th><th>Registered</th><th>Fill</th></tr></thead><tbody>{topEvents.map(event => <tr key={event.id}><td><strong>{eventTitle(event)}</strong></td><td className="mono">{countFor(event)}{event.capacity ? ` / ${event.capacity}` : ''}</td><td>{event.capacity ? `${Math.round(countFor(event) / event.capacity * 100)}%` : '—'}</td></tr>)}</tbody></table></div> : <EmptyState title="No event data" text="Published events will appear here." compact/>}</section></div><p className="analytics-note">Attendance, check-in, historical growth, and user totals are not exposed by the existing API.</p></>;
}

function EventDetails({ event, registered, userId, busy, registrationCount, close, register, deregister, role }) {
  const capacity = Number(event.capacity || 0);
  const full = capacity > 0 && registrationCount >= capacity;
  const image = event.cover_image_url || event.image_url;
  return <div className="modal-backdrop" onMouseDown={click => click.target === click.currentTarget && close()}><div className="modal details-modal stitch-details">
    {image && <img className="details-cover" src={image} alt=""/>}
    <header><div><span className="category-tag">{event.category || 'Campus event'}</span><h2>{eventTitle(event)}</h2></div><button className="icon-button" aria-label="Close event details" onClick={close}><X size={18}/></button></header>
    <p className="details-description">{event.description || 'Event details are available from the organizer.'}</p>
    <div className="details-grid"><div><CalendarDays size={17}/><span><small>DATE</small><b>{dateLabel(eventDate(event))}</b></span></div><div><Clock3 size={17}/><span><small>TIME</small><b>{event.start_time ? String(event.start_time).slice(0, 5) : 'To be announced'}{event.end_time ? ` – ${String(event.end_time).slice(0, 5)}` : ''}</b></span></div><div><MapPin size={17}/><span><small>VENUE</small><b>{eventVenue(event)}</b></span></div><div><Users size={17}/><span><small>CAPACITY</small><b>{capacity ? `${registrationCount} / ${capacity} registered · ${Math.max(0, capacity - registrationCount)} seats available` : `${registrationCount} registered`}</b></span></div></div>
    <div className="details-status"><span className={`table-badge ${isClosed(event) ? 'neutral' : 'success'}`}>{isClosed(event) ? 'Registration closed' : full ? 'At capacity' : 'Registration open'}</span><span>{registrationCount} registered</span></div>
    <footer>{role === 'student' && <button className="primary-button" disabled={!userId || busy || (!registered && (isClosed(event) || full))} onClick={() => registered ? deregister(event) : register(event)}>{busy ? <span className="spinner small"/> : registered ? 'Cancel registration' : 'Register for event'}</button>}<button className="secondary-button" onClick={close}>Close</button></footer>
  </div></div>;
}

function PeopleModal({ event, people, busy, close }) {
  return <div className="modal-backdrop" onMouseDown={click => click.target === click.currentTarget && close()}><div className="modal people-modal"><header><div><small>EVENT REGISTRATIONS</small><h2>{eventTitle(event)}</h2></div><button className="icon-button" aria-label="Close participants" onClick={close}><X size={18}/></button></header><div className="people-summary"><span><Users size={17}/>{people.length} registered students</span><span>{event.capacity ? `${Math.max(0, Number(event.capacity) - people.length)} seats remaining` : 'Open capacity'}</span></div>{busy ? <div className="loading"><span className="spinner"/>Loading registrations…</div> : people.length ? <div className="people-list">{people.map((row, index) => { const student = row.users || row.user || {}; return <div className="person-row" key={row.id || index}><div className="avatar person-avatar">{initials(student.name || student.full_name || student.email)}</div><div><b>{student.name || student.full_name || 'Student'}</b><small>{student.email || 'Email unavailable'}</small></div><span className="registered-tag"><Check size={13}/>Registered</span></div>; })}</div> : <EmptyState title="No registrations yet" text="Student registrations will show up here." compact/>}<footer><button className="secondary-button" onClick={close}>Done</button></footer></div></div>;
}

function EmptyState({ title, text, compact = false }) {
  return <div className={`empty ${compact ? 'compact' : ''}`}><div><CalendarDays size={20}/></div><h3>{title}</h3><p>{text}</p></div>;
}

createRoot(document.getElementById('root')).render(<App/>);
