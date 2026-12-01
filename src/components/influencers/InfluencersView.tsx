import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, X, Trash2, Plus, Gift as GiftIcon, Pencil, ExternalLink } from 'lucide-react';
import { InfluencerService, influencerError, GIFT_STATUS, PLATFORMS, type Influencer, type Gift } from '../../services/influencerService';
import { AdsService, DEFAULT_SETTINGS, type Settings } from '../../services/adsService';
import { DataService } from '../../services/dataService';
import type { Order } from '../../types';
import type { InfluencerPreset } from '../orders/OrderEntryModal';

const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dmy = (d: string) => d.slice(0, 10).split('-').reverse().join('/');

const Sheet: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
    <button aria-label="Close" className="absolute inset-0" style={{ background: 'rgba(0,0,0,.55)' }} onClick={onClose} />
    <div className="k-card relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-b-none sm:rounded-b-[28px] p-5 sm:p-7" style={{ background: 'var(--card)' }}>
      <div className="flex items-center justify-between gap-3 mb-4">
        <h3 className="text-xl font-bold k-display">{title}</h3>
        <button onClick={onClose} aria-label="Close" className="k-btn k-btn-ghost w-10 h-10"><X className="w-4 h-4" /></button>
      </div>
      {children}
    </div>
  </div>
);

const Stat: React.FC<{ label: string; value: string; sub?: string }> = ({ label, value, sub }) => (
  <div className="k-card p-4">
    <p className="text-sm k-muted">{label}</p>
    <p className="text-2xl font-bold tabular-nums mt-1">{value}</p>
    {sub && <p className="text-xs k-muted mt-1">{sub}</p>}
  </div>
);

const PersonForm: React.FC<{ person?: Influencer; needAddress?: boolean; onClose: () => void; onSaved: () => void }> = ({ person, needAddress, onClose, onSaved }) => {
  const [f, setF] = useState({ name: person?.name || '', platform: person?.platform || 'Instagram', handle: person?.handle || '', followers: person?.followers ? String(person.followers) : '', phone: person?.phone || '', city: person?.city || '', address: person?.address_line || '', district: person?.district || '', state: person?.state || '', pin: person?.pincode || '', note: person?.note || '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const save = async () => {
    setBusy(true); setErr('');
    try { await InfluencerService.savePerson({ id: person?.id, name: f.name.trim(), platform: f.platform, handle: f.handle.trim(), followers: f.followers ? parseInt(f.followers, 10) : null, phone: f.phone.trim(), city: f.city.trim(), address_line: f.address.trim(), district: f.district.trim(), state: f.state.trim(), pincode: f.pin.trim(), note: f.note.trim() }); onSaved(); onClose(); }
    catch (e) { setErr(influencerError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet title={person ? 'Edit influencer' : 'Add influencer'} onClose={onClose}>
      <div className="space-y-3">
        {needAddress && <p className="text-sm rounded-xl p-3" style={{ background: 'color-mix(in srgb, var(--lime) 14%, transparent)' }}>To print a label, fill in the phone, address, city and 6 digit PIN code, then press Save and Send with label again.</p>}
        <label className="block"><span className="k-label">Name</span><input className="k-field" value={f.name} onChange={set('name')} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="k-label">Platform</span><select className="k-field" value={f.platform} onChange={set('platform')}>{PLATFORMS.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label className="block"><span className="k-label">Handle</span><input className="k-field" value={f.handle} onChange={set('handle')} placeholder="@name" /></label>
          <label className="block"><span className="k-label">Followers</span><input className="k-field" type="number" min="0" value={f.followers} onChange={set('followers')} /></label>
          <label className="block"><span className="k-label">Phone</span><input className="k-field" value={f.phone} onChange={set('phone')} /></label>
        </div>
        <label className="block"><span className="k-label">Delivery address</span><input className="k-field" value={f.address} onChange={set('address')} placeholder="House, street, area" /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="k-label">City</span><input className="k-field" value={f.city} onChange={set('city')} /></label>
          <label className="block"><span className="k-label">District</span><input className="k-field" value={f.district} onChange={set('district')} /></label>
          <label className="block"><span className="k-label">State</span><input className="k-field" value={f.state} onChange={set('state')} /></label>
          <label className="block"><span className="k-label">PIN code</span><input className="k-field" inputMode="numeric" maxLength={6} value={f.pin} onChange={set('pin')} /></label>
        </div>
        <label className="block"><span className="k-label">Note</span><input className="k-field" value={f.note} onChange={set('note')} placeholder="Agreed to post a reel" /></label>
        {err && <p className="text-sm k-bad">{err}</p>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="k-btn k-btn-ghost px-5 h-11">Cancel</button><button disabled={busy || !f.name.trim()} onClick={() => void save()} className="k-btn k-btn-lime px-6 h-11">{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </Sheet>
  );
};

const GiftForm: React.FC<{ person: Influencer; gift?: Gift; settings: Settings; onClose: () => void; onSaved: () => void }> = ({ person, gift, settings, onClose, onSaved }) => {
  const piece = (qty: number) => Math.round((settings.product_cost * qty + settings.box + settings.label + settings.bag) * 100) / 100;
  const [f, setF] = useState({ date: gift?.gift_date || localDay(), product: gift?.product || '', qty: String(gift?.qty || 1), cost: gift ? String(gift.cost) : String(piece(1)), shipping: gift ? String(gift.shipping) : '', tracking: gift?.tracking || '', status: gift?.status || 'To send', link: gift?.post_link || '', note: gift?.note || '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [other, setOther] = useState(false);
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => { DataService.getStockSummary().then((rows: { product_name?: string }[]) => { const list = [...new Set(rows.map((r) => (r.product_name || '').trim()).filter(Boolean))].sort(); setNames(list); setF((p) => (p.product || other ? p : { ...p, product: list[0] || '' })); }).catch(() => {}); }, []);
  const options = f.product && !names.includes(f.product) ? [f.product, ...names] : names;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF((p) => ({ ...p, [k]: e.target.value }));
  const setQty = (e: React.ChangeEvent<HTMLInputElement>) => { const q = Math.max(1, parseInt(e.target.value, 10) || 1); setF((p) => ({ ...p, qty: e.target.value, ...(gift ? {} : { cost: String(piece(q)) }) })); };
  const save = async () => {
    setBusy(true); setErr('');
    try { await InfluencerService.saveGift({ id: gift?.id, influencer_id: person.id, gift_date: f.date, product: f.product.trim(), qty: Math.max(1, parseInt(f.qty, 10) || 1), cost: parseFloat(f.cost) || 0, shipping: parseFloat(f.shipping) || 0, tracking: f.tracking.trim(), status: f.status, post_link: f.link.trim(), note: f.note.trim() }); onSaved(); onClose(); }
    catch (e) { setErr(influencerError(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet title={gift ? `Edit gift for ${person.name}` : `Give product to ${person.name}`} onClose={onClose}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <label className="block col-span-2"><span className="k-label">Product</span><select className="k-field" value={other ? '__other' : f.product} onChange={(e) => { if (e.target.value === '__other') { setOther(true); setF((p) => ({ ...p, product: '' })); } else { setOther(false); setF((p) => ({ ...p, product: e.target.value })); } }}>{options.length === 0 && <option value="">Loading products…</option>}{options.map((p) => <option key={p} value={p}>{p}</option>)}<option value="__other">Other product (type the name)…</option></select>{other && <input className="k-field mt-2" autoFocus placeholder="Product name" value={f.product} onChange={set('product')} />}</label>
          <label className="block"><span className="k-label">Pieces</span><input className="k-field" type="number" min="1" value={f.qty} onChange={setQty} /></label>
          <label className="block"><span className="k-label">Date</span><input className="k-field" type="date" value={f.date} onChange={set('date')} /></label>
          <label className="block"><span className="k-label">Our cost (₹)</span><input className="k-field" type="number" min="0" step="0.01" value={f.cost} onChange={set('cost')} /></label>
          <label className="block"><span className="k-label">Shipping paid (₹)</span><input className="k-field" type="number" min="0" step="0.01" value={f.shipping} onChange={set('shipping')} /></label>
          <label className="block"><span className="k-label">Tracking number</span><input className="k-field" value={f.tracking} onChange={set('tracking')} /></label>
          <label className="block"><span className="k-label">Status</span><select className="k-field" value={f.status} onChange={set('status')}>{GIFT_STATUS.map((s) => <option key={s}>{s}</option>)}</select></label>
        </div>
        <label className="block"><span className="k-label">Link to their post</span><input className="k-field" value={f.link} onChange={set('link')} placeholder="https://instagram.com/…" /></label>
        <label className="block"><span className="k-label">Note</span><input className="k-field" value={f.note} onChange={set('note')} /></label>
        <p className="text-xs k-muted">Our cost is filled from your costs (product, box, label, bag). You take no money from them.</p>
        {err && <p className="text-sm k-bad">{err}</p>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className="k-btn k-btn-ghost px-5 h-11">Cancel</button><button disabled={busy || !f.product.trim()} onClick={() => void save()} className="k-btn k-btn-lime px-6 h-11">{busy ? 'Saving…' : 'Save'}</button></div>
      </div>
    </Sheet>
  );
};

export const InfluencersView: React.FC<{ orders: Order[]; onCreateOrder: (p: InfluencerPreset) => void }> = ({ orders, onCreateOrder }) => {
  const orderById = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const [people, setPeople] = useState<Influencer[]>([]);
  const [gifts, setGifts] = useState<Gift[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(true);
  const [personForm, setPersonForm] = useState<{ person?: Influencer; needAddress?: boolean } | null>(null);
  const [giftForm, setGiftForm] = useState<{ person: Influencer; gift?: Gift } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const [r, s] = await Promise.all([InfluencerService.list(), AdsService.settings().catch(() => DEFAULT_SETTINGS)]);
      setPeople(r.people); setGifts(r.gifts); setSettings(s);
    } catch (e) { setErr(influencerError(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => ({
    pieces: gifts.reduce((n, g) => n + g.qty, 0),
    cost: gifts.reduce((n, g) => n + g.cost + g.shipping, 0),
    posted: gifts.filter((g) => g.status === 'Posted').length,
    waiting: gifts.filter((g) => g.status === 'To send').length,
  }), [gifts]);

  const run = async (fn: () => Promise<void>) => { try { await fn(); await load(); } catch (e) { setErr(influencerError(e)); } };

  const pill = (status: string) => {
    const c = status === 'Posted' ? 'var(--lime)' : status === 'Delivered' ? 'var(--lime)' : status === 'Returned' ? 'var(--bad, #ef4444)' : 'var(--warn)';
    return { color: c, background: `color-mix(in srgb, ${c} 14%, transparent)` } as React.CSSProperties;
  };
  const stats = [
    { label: 'Influencers', value: String(people.length), sub: `${totals.posted} posts done` },
    { label: 'Pieces given free', value: String(totals.pieces), sub: `${totals.waiting} still to send` },
    { label: 'Total cost to us', value: inr(totals.cost), sub: 'Product, packing, shipping' },
    { label: 'Cost per post', value: totals.posted ? inr(totals.cost / totals.posted) : '—', sub: totals.posted ? 'Cost ÷ posts done' : 'No posts marked yet' },
  ];

  return (
    <div className="kdash min-h-full p-3 sm:p-5 md:p-7 space-y-5 pb-28 md:pb-10 w-full min-w-0 max-w-full">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div className="min-w-0"><h2 className="k-display text-3xl font-bold">Influencers</h2><p className="text-sm k-muted max-w-xl">People who get free products to promote us. You take no money from them, so every gift is a cost.</p></div>
        <div className="flex items-center gap-2">
          <button onClick={() => void load()} aria-label="Refresh" className="k-btn k-btn-ghost w-11 h-11"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          <button onClick={() => setPersonForm({})} className="k-btn k-btn-lime h-11 px-4"><Plus className="w-4 h-4" /> Add influencer</button>
        </div>
      </div>
      {err && <div className="k-card p-4 text-sm k-bad">{err}</div>}

      <div className="k-card grid grid-cols-2 lg:grid-cols-4 overflow-hidden">
        {stats.map((c, n) => (
          <div key={c.label} className={`p-5 min-w-0 ${n % 2 === 1 ? 'border-l k-rule' : ''} ${n > 0 ? 'lg:border-l k-rule' : ''} ${n > 1 ? 'border-t lg:border-t-0 k-rule' : ''}`}>
            <p className="text-sm k-muted">{c.label}</p>
            <p className="k-display text-3xl font-bold tabular-nums mt-1 truncate">{c.value}</p>
            <p className="text-xs k-muted mt-1">{c.sub}</p>
          </div>
        ))}
      </div>

      {!loading && !people.length && !err && <div className="k-card p-8 text-center"><GiftIcon className="w-8 h-8 mx-auto mb-2 k-muted" /><p className="font-semibold">No influencers yet</p><p className="text-sm k-muted mb-3">Add the first one, then record the product you send.</p><button onClick={() => setPersonForm({})} className="k-btn k-btn-lime h-11 px-5">Add influencer</button></div>}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
      {people.map((p) => {
        const mine = gifts.filter((g) => g.influencer_id === p.id);
        const pieces = mine.reduce((n, g) => n + g.qty, 0);
        const cost = mine.reduce((n, g) => n + g.cost + g.shipping, 0);
        const send = () => {
          if (!p.phone || !p.address_line || !p.city || !/^\d{6}$/.test(p.pincode || '')) { setErr(''); setPersonForm({ person: p, needAddress: true }); return; }
          setErr(''); onCreateOrder({ id: p.id, name: p.name, phone: p.phone, addressLine: p.address_line, city: p.city, district: p.district || '', state: p.state || '', pinCode: p.pincode || '' });
        };
        return (
          <section key={p.id} className="k-card p-5 min-w-0">
            <div className="flex items-start gap-3">
              <div aria-hidden className="w-11 h-11 rounded-full grid place-items-center font-bold k-display shrink-0" style={{ background: 'color-mix(in srgb, var(--lime) 18%, transparent)', color: 'var(--lime)' }}>{p.name.trim().charAt(0).toUpperCase()}</div>
              <div className="min-w-0 flex-1">
                <h3 className="k-display text-xl font-bold truncate">{p.name}</h3>
                <p className="text-sm k-muted break-words">{[p.handle, p.platform].filter(Boolean).join(' on ')}{p.followers ? ` · ${p.followers.toLocaleString('en-IN')} followers` : ''}</p>
                <p className="text-sm k-muted truncate">{[p.city, p.phone].filter(Boolean).join(' · ')}</p>
              </div>
              <div className="flex gap-1 shrink-0">
                <button aria-label={`Edit ${p.name}`} onClick={() => setPersonForm({ person: p })} className="k-btn k-btn-ghost w-9 h-9"><Pencil className="w-3.5 h-3.5" /></button>
                <button aria-label={`Delete ${p.name}`} onClick={() => { if (window.confirm(`Delete ${p.name} and all their gifts?`)) void run(() => InfluencerService.removePerson(p.id)); }} className="k-btn k-btn-ghost w-9 h-9"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            {p.note && <p className="text-sm mt-3">{p.note}</p>}
            <div className="flex items-center justify-between gap-3 flex-wrap mt-4 rounded-2xl k-card2 p-3">
              <p className="text-sm"><b className="tabular-nums">{pieces}</b> {pieces === 1 ? 'piece' : 'pieces'} · <b className="tabular-nums">{inr(cost)}</b> cost</p>
              <div className="flex gap-2">
                <button onClick={() => setGiftForm({ person: p })} className="k-btn k-btn-ghost h-9 px-3 text-sm">Record gift</button>
                <button onClick={send} className="k-btn k-btn-lime h-9 px-3 text-sm"><GiftIcon className="w-4 h-4" /> Send with label</button>
              </div>
            </div>
            {mine.length > 0 && (
              <ul className="mt-3 divide-y k-rule">
                {mine.map((g) => {
                  const o = g.order_id ? orderById.get(g.order_id) : undefined;
                  const status = g.status === 'Posted' ? 'Posted' : o ? o.status : g.status;
                  const track = o?.trackingNumber || g.tracking;
                  return (
                    <li key={g.id} className="py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                      <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                        <p className="text-sm font-semibold break-words">{g.product}{g.qty > 1 ? ` × ${g.qty}` : ''}</p>
                        <p className="text-xs k-muted break-words">{dmy(g.gift_date)}{g.order_id ? ` · ${g.order_id}` : ''}{track ? ` · ${track}` : ''}</p>
                      </div>
                      <span className="text-xs font-semibold rounded-full px-2.5 py-1 whitespace-nowrap" style={pill(status)}>{status}</span>
                      <span className="text-sm tabular-nums sm:w-16 sm:text-right">{inr(g.cost + g.shipping)}</span>
                      <span className="flex shrink-0 ml-auto">
                        {g.post_link && <a href={g.post_link} target="_blank" rel="noreferrer" aria-label="Open post" className="k-btn k-btn-ghost w-8 h-8"><ExternalLink className="w-3.5 h-3.5" /></a>}
                        <button aria-label="Edit gift" onClick={() => setGiftForm({ person: p, gift: g })} className="k-btn k-btn-ghost w-8 h-8"><Pencil className="w-3.5 h-3.5" /></button>
                        <button aria-label="Delete gift" onClick={() => { if (window.confirm(`Delete this gift (${g.product}, ${dmy(g.gift_date)})?`)) void run(() => InfluencerService.removeGift(g.id)); }} className="k-btn k-btn-ghost w-8 h-8"><Trash2 className="w-3.5 h-3.5" /></button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
      </div>

      {personForm && <PersonForm person={personForm.person} needAddress={personForm.needAddress} onClose={() => setPersonForm(null)} onSaved={() => void load()} />}
      {giftForm && <GiftForm person={giftForm.person} gift={giftForm.gift} settings={settings} onClose={() => setGiftForm(null)} onSaved={() => void load()} />}
    </div>
  );
};
