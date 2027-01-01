// Small Groups Hub (COH-021): Growth Groups and attendees on one map.
//
// This page shows home locations. Names never go in aria-label, title or alt:
// Sentry copies those attributes into its click trail. They are text instead,
// and `ph-no-capture` keeps PostHog from recording the page.
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { doc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { db } from '../../firebase.js';
import { onSnapshotResilient } from '../../utils/resilientSnapshot.js';
import { MobileCtx } from '../../hooks/useMobile.js';
import { B, f1, f2, inp } from '../../components/brand/tokens.js';
import {
  NO_FILTERS, OUTSIDE, groupColor, isMapped, householdKey, matches, pickGroup, atSameSpot, slices, byHousehold, summarize, overview,
} from '../../lib/smallGroupsMap.js';
import { Btn, card, heading, muted, pcoLink } from './smallGroupsParts.jsx';
import { SmallGroupsAttendance } from './SmallGroupsAttendance.jsx';
import { SmallGroupsChanges } from './SmallGroupsChanges.jsx';

const HOME_AREA = [[38.55, -77.85], [39.13, -76.95]];
const MILE = 1609.344;
const srOnly = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' };
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;

function dotIcon(parts, radius, label) {
  const size = radius * 2 + 4, m = size / 2;
  let angle = -Math.PI / 2, shapes = '';
  if (parts.length === 1) shapes = `<circle cx="${m}" cy="${m}" r="${radius}" fill="${parts[0][0]}"/>`;
  else {
    for (const [color, share] of parts) {
      const end = angle + 2 * Math.PI * share;
      const at = (a) => `${m + radius * Math.cos(a)} ${m + radius * Math.sin(a)}`;
      shapes += `<path d="M${m} ${m}L${at(angle)}A${radius} ${radius} 0 ${share > 0.5 ? 1 : 0} 1 ${at(end)}Z" fill="${color}"/>`;
      angle = end;
    }
  }
  const el = document.createElement('div');
  el.innerHTML = `<svg width="${size}" height="${size}" aria-hidden="true" style="display:block;filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))">${shapes}<circle cx="${m}" cy="${m}" r="${radius}" fill="none" stroke="#fff" stroke-width="1.8"/></svg>`;
  const text = document.createElement('span');
  Object.assign(text.style, { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' });
  text.textContent = label;
  el.append(text);
  return L.divIcon({ className: '', iconSize: [size, size], html: el });
}

// Who is listed in the side panel: households, with everyone in each.
function Households({ panel, data, groupName }) {
  return byHousehold(panel.people).map(h => (
    <div key={h.key} style={{ marginTop: 10 }}>
      <div style={{ fontFamily: f1, fontWeight: 700, fontSize: 14 }}>{h.name}</div>
      <ul style={{ margin: 0, paddingLeft: 18, fontFamily: f2, fontSize: 14, lineHeight: 1.5 }}>
        {data.people.filter(p => !p.missing && householdKey(p) === h.key).sort((a, b) => Number(a.child) - Number(b.child)).map(p => (
          <li key={p.id}>
            <a href={pcoLink(p.id)} target="_blank" rel="noreferrer" style={{ color: B.teal }}>{p.name}</a>
            {p.child ? ' (child)' : ''}: {p.groups.length ? p.groups.map(g => groupName(g) + (p.leads.includes(g) ? ' (leader)' : '')).join('; ') : 'not in a group'}
          </li>
        ))}
      </ul>
    </div>
  ));
}

function GroupMap({ data, shown, filters, onSelect, drawing, onDrawn, circle, focus, hidden, isMobile }) {
  const box = useRef(null), map = useRef(null), layer = useRef(null), ring = useRef(null);
  const live = useRef({});
  const [zoom, setZoom] = useState(10);
  useEffect(() => { live.current = { onSelect, onDrawn, drawing }; });

  useEffect(() => {
    const m = L.map(box.current, { zoomSnap: 0.5 });
    L.tileLayer('https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18, maxNativeZoom: 16, attribution: 'Map: U.S. Geological Survey',
    }).addTo(m);
    L.control.scale({ metric: false }).addTo(m);
    m.getPane('tilePane').style.opacity = 0.7;
    m.fitBounds(HOME_AREA);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    setZoom(m.getZoom());
    m.on('zoomend', () => setZoom(m.getZoom()));
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => { if (!hidden) map.current?.invalidateSize(); }, [hidden, isMobile]);

  useEffect(() => {
    const groups = new Map(data.groups.map(g => [g.id, g]));
    const scale = Math.max(0.75, Math.min(1.5, 1 + (zoom - 10) * 0.15));
    layer.current.clearLayers();
    for (const here of atSameSpot(shown)) {
      const names = byHousehold(here).map(h => h.name);
      const inGroups = [...new Set(here.flatMap(p => p.groups))].map(g => groups.get(g)?.name).filter(Boolean);
      const radius = Math.min(15, 4.5 + 2.1 * Math.sqrt(here.length)) * scale;
      const icon = dotIcon(slices(here, filters, g => groupColor(groups.get(g))), radius, `${names.join(', ')}, ${people(here.length)}, ${inGroups.join(', ') || 'not in a group'}`);
      // Not tab stops: there are hundreds. The search box reaches everyone by keyboard.
      const marker = L.marker([here[0].lat, here[0].lng], { icon, keyboard: false, zIndexOffset: -Math.round(radius * 100) });
      const tip = document.createElement('div');
      for (const line of [...names, inGroups.join('; ') || 'Not in a group']) tip.append(Object.assign(document.createElement('div'), { textContent: line }));
      marker.bindTooltip(tip);
      marker.on('click', () => { if (!live.current.drawing) live.current.onSelect({ title: `${people(here.length)} here`, people: here }); });
      layer.current.addLayer(marker);
    }
  }, [data, shown, filters, zoom]);

  useEffect(() => {
    ring.current?.remove();
    ring.current = circle ? L.circle(circle.center, { radius: circle.radius, color: B.navy, weight: 2, fillOpacity: 0.08, interactive: false }).addTo(map.current) : null;
  }, [circle]);

  useEffect(() => {
    if (focus?.area) map.current.fitBounds(HOME_AREA);
    else if (focus) map.current.setView([focus.lat, focus.lng], 14);
  }, [focus]);

  // Drawing: press, drag, let go. Pointer events cover mouse, pen and touch.
  useEffect(() => {
    if (!drawing) return undefined;
    const m = map.current, el = box.current;
    const handlers = [m.dragging, m.touchZoom, m.doubleClickZoom];
    handlers.forEach(h => h?.disable());
    el.style.touchAction = 'none';
    el.style.cursor = 'crosshair';
    let start = null, pointer = null, temp = null;
    const down = (e) => {
      if (start || e.target.closest('.leaflet-control')) return;
      e.preventDefault();
      e.stopPropagation();
      start = m.mouseEventToLatLng(e);
      pointer = e.pointerId;
      temp = L.circle(start, { radius: 1, color: B.navy, weight: 2, fillOpacity: 0.08, interactive: false }).addTo(m);
      el.setPointerCapture(pointer);
    };
    const move = (e) => { if (start && e.pointerId === pointer) temp.setRadius(Math.max(1, m.distance(start, m.mouseEventToLatLng(e)))); };
    const up = (e) => {
      if (!start || e.pointerId !== pointer) return;
      const made = { center: [start.lat, start.lng], radius: temp.getRadius() };
      temp.remove();
      start = null;
      if (e.type === 'pointerup' && made.radius > 150) live.current.onDrawn(made);
    };
    el.addEventListener('pointerdown', down, true);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      temp?.remove();
      el.removeEventListener('pointerdown', down, true);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.style.touchAction = '';
      el.style.cursor = '';
      if (map.current) handlers.forEach(h => h?.enable());
    };
  }, [drawing]);

  return <div ref={box} data-testid="sg-map" style={{ display: hidden ? 'none' : 'block', height: isMobile ? '60vh' : 'max(460px, calc(100vh - 360px))', borderRadius: 10, isolation: 'isolate', background: B.warmGray }} />;
}

export function SmallGroupsPage({ userProfile }) {
  const isMobile = useContext(MobileCtx);
  const churchId = userProfile.churchId;
  const [tab, setTab] = useState('map');
  const [data, setData] = useState(null);
  const [status, setStatus] = useState(null);
  const [problem, setProblem] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const [many, setMany] = useState(false);
  const [panel, setPanel] = useState(null);
  const [circle, setCircle] = useState(null);
  const [drawing, setDrawing] = useState(false);
  const [focus, setFocus] = useState(null);
  const [fixing, setFixing] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    const failed = (e, { willRetry } = {}) => {
      if (willRetry) return;
      // Access removed, or the read failed for good: nothing stays on screen.
      setData(null);
      setPanel(null);
      setProblem(e?.code === 'permission-denied' ? 'You no longer have access to this hub.' : "The map couldn't be loaded. Check your connection and reload the page.");
    };
    const a = onSnapshotResilient('smallGroups:current', doc(db, `churches/${churchId}/smallGroups/current`), s => {
      setProblem(s.exists() ? '' : 'Nothing has been loaded from Planning Center yet. Select Update now.');
      setData(s.exists() ? s.data() : null);
    }, failed);
    const b = onSnapshotResilient('smallGroups:status', doc(db, `churches/${churchId}/smallGroups/status`), s => setStatus(s.data() || null), () => {});
    return () => { a(); b(); };
  }, [churchId]);

  const all = useMemo(() => data?.people || [], [data]);
  const shown = useMemo(() => all.filter(p => isMapped(p) && matches(p, filters)), [all, filters]);
  const inCircle = useMemo(() => {
    if (!circle) return null;
    const c = L.latLng(circle.center);
    return shown.filter(p => c.distanceTo([p.lat, p.lng]) <= circle.radius);
  }, [circle, shown]);

  const groupName = (id) => data.groups.find(g => g.id === id)?.name || 'a group';
  const setFilter = (patch) => { setFilters(f => ({ ...f, ...patch })); setPanel(null); };
  const clearCircle = () => { setCircle(null); setPanel(null); };
  const reset = () => { setFilters(NO_FILTERS); setMany(false); setCircle(null); setDrawing(false); setPanel(null); setFixing(false); setQ(''); };

  async function update() {
    setBusy(true);
    setNote('');
    try {
      await httpsCallable(getFunctions(), 'refreshSmallGroups', { timeout: 300000 })();
      setNote('Updated.');
    } catch (e) {
      setNote(e?.code === 'functions/aborted' ? e.message : "The update didn't finish. The map still shows the last good data.");
    } finally { setBusy(false); }
  }
  const updateBtn = <Btn on={false} onClick={update} disabled={busy}>{busy ? 'Updating…' : 'Update now'}</Btn>;

  if (!data) {
    return (
      <div className="ph-no-capture" style={{ ...card, textAlign: 'center', padding: 40, fontFamily: f2, color: B.textMid }}>
        <p role="status">{problem || 'Loading the map…'}</p>
        {problem.startsWith('Nothing') && updateBtn}
        <p style={muted} role="status">{note}</p>
      </div>
    );
  }

  const o = overview(data), now = summarize(shown);
  const picked = filters.groups;
  const refreshed = data.listRefreshed ? new Date(data.listRefreshed) : null;
  const updated = data.updatedAt?.toDate?.();
  const stale = refreshed && updated && updated - refreshed > 7 * 86400000;
  const term = q.trim().toLowerCase();
  const hits = term.length > 1 ? all.filter(p => !p.missing && `${p.name} ${p.householdName}`.toLowerCase().includes(term)) : [];
  const bad = all.filter(p => !isMapped(p)).sort((a, b) => a.reason.localeCompare(b.reason) || a.name.localeCompare(b.name));
  const side = circle
    ? (() => {
      const s = summarize(inCircle);
      return { title: `${(circle.radius / MILE).toFixed(1)}-mile circle: ${s.inGroup} in groups, ${s.outside} not in a group (${s.outsideHomes} ${s.outsideHomes === 1 ? 'household' : 'households'})`, people: inCircle };
    })()
    : panel;
  const find = (p) => {
    reset();
    if (isMapped(p)) setFocus({ lat: p.lat, lng: p.lng });
    setPanel({ title: isMapped(p) ? 'Found' : `Not on the map: ${p.reason.toLowerCase()}`, people: [p] });
  };
  // Who was selected. On a phone it sits right under the map, where it can be seen.
  const details = (
    <div aria-live="polite" data-testid="sg-details" style={{ background: B.tealPale, borderRadius: 10, padding: 12, marginTop: 10, maxHeight: 360, overflowY: 'auto' }}>
      {side ? <><strong style={{ fontFamily: f1, fontSize: 14 }}>{side.title}</strong><Households panel={side} data={data} groupName={groupName} /></> : 'Select a dot to see who lives there.'}
    </div>
  );
  const select = { ...inp, minHeight: 42, padding: '8px 10px' };

  return (
    <div className="ph-no-capture" style={{ fontFamily: f2, color: B.textDark }}>
      <h2 style={{ margin: 0, fontFamily: f1, fontSize: isMobile ? 20 : 24, color: B.navy }}>Small Groups</h2>
      <p style={{ margin: '2px 0 10px', fontSize: 14, color: B.textMid }}>
        {o.groups} Growth Groups · {o.inGroup} people in a group · {o.outside} attendees not in a group · {Math.round(o.rate * 100)}% of attendees in a group
      </p>
      {status?.ok === false && <p role="status" style={{ ...card, padding: 10, marginBottom: 10, background: B.goldLight }}>The last update from Planning Center didn&apos;t finish. This is the last good data.</p>}
      {stale && <p role="status" style={{ ...card, padding: 10, marginBottom: 10, background: B.goldLight }}>The attendee list in Planning Center was last refreshed {refreshed.toLocaleDateString()}. Anyone added since then is missing here.</p>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        {[['map', 'Map'], ['attendance', 'Attendance'], ['changes', 'Changes']].map(([v, label]) => <Btn key={v} on={tab === v} onClick={() => setTab(v)}>{label}</Btn>)}
      </div>
      {tab === 'attendance' && <SmallGroupsAttendance churchId={churchId} data={data} failedLast={status?.attendance === false} />}
      {tab === 'changes' && <SmallGroupsChanges churchId={churchId} data={data} />}

      {/* The map stays mounted so its filters and position survive a visit to another tab. */}
      <div style={{ display: tab === 'map' ? 'grid' : 'none', gridTemplateColumns: isMobile ? 'minmax(0,1fr)' : 'minmax(0,1fr) 320px', gap: 14, alignItems: 'start' }}>
        <section style={card}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            {[['all', 'Everyone'], ['in', 'In groups'], ['out', 'Not in a group']].map(([v, label]) => (
              <Btn key={v} on={!picked.length && filters.view === v} onClick={() => setFilter({ view: v, groups: [] })}>{label}</Btn>
            ))}
            <Btn on={drawing} onClick={() => { setFixing(false); setCircle(null); setDrawing(d => !d); }}>{drawing ? 'Drag on the map…' : 'Draw a circle'}</Btn>
            {circle && <Btn on={false} onClick={clearCircle}>Clear circle</Btn>}
            <Btn on={false} onClick={() => { setFixing(false); setFocus({ area: true }); }}>Fit area</Btn>
            <Btn on={fixing} onClick={() => { setDrawing(false); setFixing(x => !x); }}>To fix: {o.toFix}</Btn>
          </div>
          <p role="status" style={{ margin: '0 0 8px', fontWeight: 600, color: B.teal }}>
            {people(now.total)} on the map: {now.inGroup} in {picked.length === 1 ? groupName(picked[0]) : picked.length ? `${picked.length} selected groups` : 'groups'}
            {(!picked.length || filters.near) && `, ${now.outside} not in a group`}
          </p>
          <GroupMap data={data} shown={shown} filters={filters} onSelect={setPanel} drawing={drawing} hidden={fixing || tab !== 'map'} isMobile={isMobile}
            onDrawn={c => { setCircle(c); setDrawing(false); }} circle={circle} focus={focus} />
          {isMobile && !fixing && details}
          {fixing && (
            <div style={{ overflowX: 'auto' }}>
              <p style={muted}>These people aren&apos;t on the map. Fix the address in Planning Center and they&apos;ll appear after the next update.</p>
              {o.waiting > 0 && <p style={muted}>{people(o.waiting)} marked &quot;Lookup unavailable&quot; need nothing from you; the address service was down and will be tried again.</p>}
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, marginTop: 8 }}>
                <thead><tr>{['Person', 'Why', 'Groups'].map(h => <th key={h} scope="col" style={{ textAlign: 'left', padding: '7px 8px', fontFamily: f1 }}>{h}</th>)}</tr></thead>
                <tbody>{bad.map(p => (
                  <tr key={p.id} style={{ borderTop: `1px solid ${B.sand}` }}>
                    <td style={{ padding: '8px' }}><a href={pcoLink(p.id)} target="_blank" rel="noreferrer" style={{ color: B.teal }}>{p.name}</a></td>
                    <td style={{ padding: '8px' }}>{p.reason}</td>
                    <td style={{ padding: '8px' }}>{p.groups.map(groupName).join('; ') || 'Not in a group'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <p style={{ ...muted, marginTop: 8 }}>
            <span aria-hidden="true" style={{ display: 'inline-block', width: 11, height: 11, borderRadius: 6, background: OUTSIDE, marginRight: 5, verticalAlign: -1 }} />
            Orange is not in a group. Split dots are more than one color at one address. Bigger dots are more people. Locations are street estimates.
          </p>
        </section>

        <aside style={card}>
          <label htmlFor="sg-search" style={srOnly}>Find a person or household</label>
          <input id="sg-search" type="search" autoComplete="off" placeholder="Find a person or household" value={q} onChange={e => setQ(e.target.value)} style={inp} />
          {hits.slice(0, 10).map(p => (
            <button key={p.id} type="button" onClick={() => find(p)} style={{ display: 'block', width: '100%', minHeight: 40, textAlign: 'left', border: 'none', borderBottom: `1px solid ${B.sand}`, background: 'none', cursor: 'pointer', fontFamily: f2, fontSize: 14, color: B.textDark }}>
              {p.name}{isMapped(p) ? '' : ' (not on the map)'}
            </button>
          ))}
          {hits.length > 10 && <p style={muted}>{hits.length - 10} more. Keep typing.</p>}
          {term.length > 1 && !hits.length && <p style={muted}>No one found.</p>}

          {!isMobile && details}

          <h3 style={heading}>Growth Groups <span style={{ ...muted, fontWeight: 400 }}>on the map / total</span></h3>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 36, fontSize: 14 }}>
            <input type="checkbox" checked={many} onChange={e => setMany(e.target.checked)} style={{ width: 18, height: 18 }} />
            Pick more than one group
          </label>
          {picked.length > 0 && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 36, fontSize: 14 }}>
              <input type="checkbox" checked={filters.near} onChange={e => setFilter({ near: e.target.checked })} style={{ width: 18, height: 18 }} />
              Also show people not in a group
            </label>
          )}
          {data.groups.map(g => {
            const on = picked.includes(g.id), members = all.filter(p => p.groups.includes(g.id));
            return (
              <button key={g.id} type="button" aria-pressed={on}
                onClick={e => { const add = many || e.metaKey || e.ctrlKey || e.shiftKey; setFilters(f => pickGroup(f, g.id, add)); setPanel(null); }}
                style={{ display: 'flex', alignItems: 'center', gap: 9, width: '100%', minHeight: 38, padding: '5px 8px', border: 'none', borderRadius: 8, cursor: 'pointer', textAlign: 'left', fontFamily: f2, fontSize: 14, background: on ? B.navy : 'transparent', color: on ? B.white : B.textDark }}>
                <span aria-hidden="true" style={{ width: 14, height: 14, borderRadius: 7, flex: 'none', background: groupColor(g), border: '1px solid rgba(0,0,0,.2)' }} />
                {g.name}
                <b style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{members.filter(isMapped).length} / {members.length}</b>
              </button>
            );
          })}

          <h3 style={heading}>Filters</h3>
          {[
            ['age', 'Age', [['', 'Everyone'], ['adult', 'Adults only'], ['child', 'Children only']]],
            ['status', 'People not in a group', [['', 'All of them'], ['none', 'No one in the household is in a group'], ['partly', 'Someone else in the household is in a group'], ['unknown', 'No household in Planning Center']]],
            ['membership', 'Planning Center membership', [['', 'All'], ...[...new Set(all.filter(p => !p.missing).map(p => p.membership))].sort().map(m => [m, m])]],
          ].map(([key, label, options]) => (
            <label key={key} style={{ display: 'block', marginBottom: 10, fontSize: 14 }}>{label}
              <select value={filters[key]} onChange={e => setFilter({ [key]: e.target.value })} style={select}>
                {options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
              </select>
            </label>
          ))}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn on={false} onClick={() => { reset(); setFocus({ area: true }); }}>Reset everything</Btn>
            {updateBtn}
          </div>
          <p style={{ ...muted, marginTop: 8 }} role="status">{note}</p>
          <p style={muted}>From Planning Center{updated ? `, updated ${updated.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : ''}. Updates every night. Keep this private: it shows where people live.</p>
        </aside>
      </div>
    </div>
  );
}
