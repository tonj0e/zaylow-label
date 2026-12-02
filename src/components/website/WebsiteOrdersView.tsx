import React, { useEffect, useMemo, useState } from 'react';
import { Globe, ArrowRight } from 'lucide-react';
import type { Order } from '../../types';
import { PriceService } from '../../services/priceService';
import { AdsService, buildStats, orderValue, weekKey, monthKey, DEFAULT_SETTINGS, type Settings, type DayStat } from '../../services/adsService';

const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
type Range = 'day' | 'week' | 'month';
export const isWebsiteOrder = (o: { notes?: string }) => /WEB:1/.test(o.notes || '');

const labelOf = (key: string) => {
  if (key.length === 7) return new Date(`${key}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return new Date(`${key}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

const Stat: React.FC<{ label: string; value: string; sub?: string; tone?: 'good' | 'bad' }> = ({ label, value, sub, tone }) => (
  <div className="k-card p-4">
    <p className="text-sm k-muted">{label}</p>
    <p className={`text-2xl sm:text-3xl font-bold k-display tabular-nums mt-1 ${tone === 'bad' ? 'k-bad' : tone === 'good' ? 'k-good' : ''}`}>{value}</p>
    {sub && <p className="text-xs k-muted mt-1">{sub}</p>}
  </div>
);

/** Orders placed through the website, with the same profit rules as every other order (value minus product, packing and shipping). */
export const WebsiteOrdersView: React.FC<{ orders: Order[]; onOpenOrders: () => void }> = ({ orders, onOpenOrders }) => {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [tariffs, setTariffs] = useState<Map<string, number>>(new Map());
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [range, setRange] = useState<Range>('day');

  useEffect(() => {
    AdsService.settings().then(setSettings).catch(() => {});
    AdsService.tariffs().then(setTariffs).catch(() => {});
    PriceService.getAll().then((r) => setPrices(r.prices)).catch(() => {});
  }, []);

  const web = useMemo(() => orders.filter(isWebsiteOrder), [orders]);
  const keyOf = range === 'day' ? (d: string) => d : range === 'week' ? weekKey : monthKey;
  const rows = useMemo(() => buildStats(web, new Map(), settings, keyOf, tariffs, prices), [web, settings, range, tariffs, prices]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = useMemo(() => buildStats(web, new Map(), settings, () => 'all', tariffs, prices)[0], [web, settings, tariffs, prices]);

  const open = web.filter((o) => !['Delivered', 'Claims', 'Returned', 'Cancelled'].includes(o.status));
  const sold = web.filter((o) => o.status !== 'Cancelled');
  const sales = sold.reduce((n, o) => n + orderValue(o, settings, prices), 0);
  const cod = sold.filter((o) => o.paymentType === 'COD').length;
  const recent = [...web].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 15);

  return (
    <div className="kdash min-h-full p-4 sm:p-5 md:p-7 pb-32 md:pb-28">
      <div className="space-y-5 max-w-6xl mx-auto">
        <header className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-3xl sm:text-4xl font-bold leading-none k-display flex items-center gap-3"><Globe className="w-8 h-8 k-lime-text" /> Website orders</h2>
            <p className="text-sm k-muted mt-2">Orders placed on zaylow.com. They arrive by themselves, and profit is worked out the same way as for your other orders.</p>
          </div>
          <button onClick={onOpenOrders} className="k-btn k-btn-ink px-5 py-3 text-sm">Open in Orders <ArrowRight className="w-4 h-4" /></button>
        </header>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Website orders" value={String(web.length)} sub={`${open.length} still on the way or waiting`} />
          <Stat label="Order value" value={inr(sales)} sub={`${cod} COD · ${sold.length - cod} prepaid`} />
          <Stat label="Delivered" value={String(all?.delivered || 0)} sub={`${all?.returned || 0} returned · ${all?.cancelled || 0} cancelled`} />
          <Stat label="Profit so far" value={inr(all?.profit || 0)} tone={(all?.profit || 0) < 0 ? 'bad' : 'good'} sub="delivered orders only" />
        </div>

        <section className="k-card p-5" aria-label="Website orders and profit">
          <div className="flex items-center justify-between gap-3 mb-3 flex-wrap">
            <h3 className="font-bold">Orders and profit</h3>
            <div className="flex gap-2" role="group" aria-label="Range">
              {(['day', 'week', 'month'] as Range[]).map((r) => (
                <button key={r} aria-pressed={range === r} onClick={() => setRange(r)} className={`k-btn h-9 px-4 ${range === r ? 'k-btn-lime' : 'k-btn-ghost'}`}>{r === 'day' ? 'Daily' : r === 'week' ? 'Weekly' : 'Monthly'}</button>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[560px]">
              <thead><tr className="text-left k-muted"><th className="py-2 pr-3 font-medium">{range === 'day' ? 'Day' : range === 'week' ? 'Week' : 'Month'}</th><th className="py-2 pr-3 text-right font-medium">Orders</th><th className="py-2 pr-3 text-right font-medium">Delivered</th><th className="py-2 pr-3 text-right font-medium">Returned</th><th className="py-2 pr-3 text-right font-medium">Delivered value</th><th className="py-2 text-right font-medium">Profit</th></tr></thead>
              <tbody>
                {rows.slice(0, range === 'day' ? 31 : 12).map((r: DayStat) => (
                  <tr key={r.key} className="border-t k-rule">
                    <td className="py-2.5 pr-3 font-semibold">{labelOf(r.key)}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{r.orders}{r.open > 0 && <span className="k-muted text-xs"> ({r.open} open)</span>}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{r.delivered}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{r.returned}</td>
                    <td className="py-2.5 pr-3 text-right tabular-nums">{inr(r.revenue)}</td>
                    <td className={`py-2.5 text-right tabular-nums font-bold ${r.profit < 0 ? 'k-bad' : 'k-good'}`}>{inr(r.profit)}</td>
                  </tr>
                ))}
                {rows.length === 0 && <tr><td colSpan={6} className="py-6 text-center k-muted">No website orders yet. They show here the moment a customer orders.</td></tr>}
              </tbody>
            </table>
          </div>
          <p className="text-xs k-muted mt-3">Delivered orders earn the order value minus product, packing and shipping. Returned orders lose packing and shipping. Orders still on the way are not counted in profit yet. There is no ad spend here.</p>
        </section>

        <section className="k-card p-5" aria-label="Latest website orders">
          <h3 className="font-bold mb-3">Latest website orders</h3>
          {recent.length === 0 ? <p className="text-sm k-muted">Nothing yet.</p> : (
            <ul>
              {recent.map((o) => (
                <li key={o.id} className="flex items-center gap-3 py-2.5 border-t k-rule first:border-t-0 text-sm">
                  <span className="font-mono font-semibold w-24 shrink-0">{o.id}</span>
                  <span className="flex-1 min-w-0 truncate">{o.customer.name} <span className="k-muted">· {o.customer.city || o.customer.state}</span></span>
                  <span className="hidden sm:block k-muted">{o.paymentType}</span>
                  <span className="w-20 text-right font-semibold tabular-nums">{inr(orderValue(o, settings, prices))}</span>
                  <span className="w-24 text-right text-xs rounded-full px-2.5 py-1 k-card2">{o.status}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
