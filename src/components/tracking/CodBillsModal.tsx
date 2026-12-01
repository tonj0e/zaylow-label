import React, { useRef, useState } from 'react';
import { X, FileSpreadsheet, Loader2, Check, AlertTriangle } from 'lucide-react';
import type { Order } from '../../types';
import { BulkImporterService } from '../../services/bulkImporter';
import { saveCodBills } from '../../utils/codBillsStore';
import type { CodBill } from '../../utils/codBillsStore';

const num = (v: unknown) => { const n = parseFloat(String(v ?? '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const find = (headers: string[], ...res: RegExp[]) => { for (const re of res) { const h = headers.find((x) => re.test(x)); if (h) return h; } return ''; };
const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

interface Props {
  orders: Order[];
  onApplyDelivered: (items: { id: string; date: string }[], onProgress?: (done: number, total: number) => void) => Promise<{ saved: number; failed: string[] }>;
  onClose: () => void;
  onSaved: () => void;
}

interface Article { awb: string; date: string; cod: number; invoice: string }
/** "02-11-2026" or "2 Nov 2026" to 2026-11-02. */
const isoDay = (v: unknown): string => {
  const t = String(v ?? '').trim();
  const dmy = t.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s.*)?$/);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const d = new Date(t);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Reads the "COD Bills Report" Excel from India Post. Bills from several files are merged by invoice number. */
export const CodBillsModal: React.FC<Props> = ({ orders, onApplyDelivered, onClose, onSaved }) => {
  const [bills, setBills] = useState<CodBill[] | null>(null);
  const [articles, setArticles] = useState<Article[]>([]);
  const [progress, setProgress] = useState('');
  const [fileName, setFileName] = useState('');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const readOne = async (f: File): Promise<{ bills: CodBill[]; articles: Article[] }> => {
    const data = await BulkImporterService.parseFile(f);
    const h = data.headers;
    const aNo = find(h, /article[\s_-]*number/i, /article/i);
    if (aNo && !find(h, /bill[\s_-]*amount/i)) {
      const aInv = find(h, /invoice/i); const aDate = find(h, /delivered[\s_-]*date/i); const aCod = find(h, /cod[\s_-]*value/i, /amount/i);
      return { bills: [], articles: data.rows.map((r): Article => ({ awb: String(r[aNo] ?? '').trim().toUpperCase(), date: isoDay(r[aDate]), cod: num(r[aCod]), invoice: String(r[aInv] ?? '').trim() })).filter((a) => a.awb) };
    }
    const cId = find(h, /invoice/i, /bill[\s_-]*id/i);
    const cDate = find(h, /bill[\s_-]*date/i);
    const cAmt = find(h, /bill[\s_-]*amount/i, /amount/i);
    const cStatus = find(h, /payment[\s_-]*status/i, /status/i);
    const cPaid = find(h, /payment[\s_-]*date/i);
    if (!cId || !cAmt || !cStatus) throw new Error(`${f.name} does not look like the COD Bills Report. It needs the columns: invoice number, bill amount and payment status.`);
    const bills = data.rows.map((r): CodBill => ({
      id: String(r[cId] ?? '').trim(),
      date: cDate ? String(r[cDate] ?? '') : '',
      amount: num(r[cAmt]),
      status: String(r[cStatus] ?? '').trim(),
      paidOn: cPaid && String(r[cPaid] ?? '').trim() !== '—' ? String(r[cPaid]) : undefined,
    })).filter((b) => b.id);
    return { bills, articles: [] };
  };

  // Every page of the report can be chosen together. The same invoice is kept once.
  const load = async (files: FileList | File[] | undefined | null) => {
    const list = files ? Array.from(files) : [];
    if (list.length === 0) return;
    setReading(true); setError(''); setFileName(list.length === 1 ? list[0].name : `${list.length} files`);
    try {
      const all = new Map<string, CodBill>();
      const arts = new Map<string, Article>();
      for (const f of list) { const r = await readOne(f); r.bills.forEach((b) => all.set(b.id, b)); r.articles.forEach((a) => arts.set(a.awb, a)); }
      if (all.size === 0 && arts.size === 0) throw new Error('No bills or parcels were found in these files.');
      setBills([...all.values()]);
      setArticles([...arts.values()]);
    } catch (e: any) {
      setError(e?.message || 'That file could not be read.');
      setBills(null);
    } finally {
      setReading(false);
    }
  };

  const remitted = (bills || []).filter((b) => /remit/i.test(b.status)).reduce((n, b) => n + b.amount, 0);
  const pending = (bills || []).filter((b) => !/remit/i.test(b.status)).reduce((n, b) => n + b.amount, 0);

  // Parcels listed in the bills: match each tracking number to an order here.
  const byAwb = new Map(orders.filter((o) => o.trackingNumber).map((o) => [String(o.trackingNumber).trim().toUpperCase(), o]));
  const matched = articles.map((a) => ({ a, o: byAwb.get(a.awb) })).filter((x): x is { a: Article; o: Order } => !!x.o);
  // Cancelled, Returned and Claims orders are never changed by an import: they are listed for you to check instead
  const held = matched.filter(({ o }) => ['Cancelled', 'Returned', 'Claims'].includes(o.status));
  const toFix = matched.filter(({ a, o }) => a.date && !['Cancelled', 'Returned', 'Claims'].includes(o.status) && (o.status !== 'Delivered' || o.deliveredAt !== a.date));
  const statusChange = toFix.filter(({ o }) => o.status !== 'Delivered').length;
  const missing = articles.length - matched.length;
  const lost = articles.filter((a) => !byAwb.has(a.awb));
  const differ = matched.filter(({ a, o }) => a.cod > 0 && Math.round(o.codAmount) !== Math.round(a.cod));

  const save = async () => {
    if (!bills) return;
    if (toFix.length > 0) {
      setReading(true);
      const res = await onApplyDelivered(toFix.map(({ a, o }) => ({ id: o.id, date: a.date })), (d, t) => setProgress(`Updating parcels ${d} of ${t}…`));
      setReading(false);
      if (res.failed.length) { setError(`${res.failed.length} parcels could not be updated. Try again.`); return; }
    }
    const where = bills.length ? await saveCodBills(bills) : 'shared';
    if (where === 'browser') window.alert('The bills were saved in this browser only, because the cod_bills table is not in Supabase yet. Run the new SQL file (supabase/migrations/20261201000000_cod_bills.sql.txt) once so every device shows the same numbers.');
    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex items-start justify-center p-3 sm:p-6 overflow-y-auto" style={{ background: 'rgba(0,0,0,.6)' }} role="dialog" aria-modal="true" aria-label="Import COD bills" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="k-card w-full max-w-2xl shadow-2xl my-auto k-rise" style={{ ['--i' as string]: 0 }}>
        <div className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <h3 className="text-2xl font-bold k-display">Import COD bills</h3>
            <p className="text-sm k-muted mt-1">On the India Post site open <strong>COD Bills Report</strong> and press <strong>Export to Excel</strong>. Drop every page you exported here (you can pick all of them together) to see how much India Post has paid you and how much is still pending. You can also drop the bill's parcel lists (articles-bill files): the parcels in them are marked Delivered.</p>
          </div>
          <button onClick={onClose} aria-label="Close" className="k-btn k-btn-ghost w-10 h-10 shrink-0"><X className="w-4 h-4" /></button>
        </div>

        <div className="px-6 py-5 space-y-4">
          {error && <p role="alert" className="text-sm font-medium flex items-start gap-2"><AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 k-bad" /> {error}</p>}
          {!bills ? (
            <div
              className="rounded-2xl text-center px-6 py-12 transition-colors"
              style={{ border: `2px dashed ${dragging ? 'var(--ink)' : 'var(--line)'}`, background: dragging ? 'var(--card2)' : undefined }}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); void load(e.dataTransfer.files); }}
            >
              <span className="w-14 h-14 rounded-2xl k-card2 mx-auto flex items-center justify-center mb-3">{reading ? <Loader2 className="w-7 h-7 animate-spin" /> : <FileSpreadsheet className="w-7 h-7" />}</span>
              <p className="text-lg font-bold k-display">{reading ? 'Reading…' : 'Drop the COD bill files here'}</p>
              <button onClick={() => input.current?.click()} disabled={reading} className="k-btn k-btn-ink px-6 py-3 text-sm mt-4">Choose files</button>
              <input ref={input} type="file" multiple accept=".csv,.xlsx,.xls" className="hidden" aria-label="Choose the COD Bills files" onChange={(e) => { void load(e.target.files); e.target.value = ''; }} />
            </div>
          ) : (
            <>
              <p className="text-sm"><span className="font-semibold">{fileName}</span> <span className="k-muted">· {bills.length} bills{articles.length ? ` · ${articles.length} parcels` : ''}</span></p>
              {bills.length > 0 && <dl className="grid grid-cols-2 gap-3">
                <div className="k-card p-4"><dt className="text-xs k-muted">Paid to you (remitted)</dt><dd className="text-3xl font-bold k-display mt-1">{inr(remitted)}</dd><dd className="text-xs k-muted mt-1">{bills.filter((b) => /remit/i.test(b.status)).length} bills</dd></div>
                <div className="k-card p-4"><dt className="text-xs k-muted">Still pending</dt><dd className="text-3xl font-bold k-display mt-1">{inr(pending)}</dd><dd className="text-xs k-muted mt-1">{bills.filter((b) => !/remit/i.test(b.status)).length} bills</dd></div>
              </dl>}
              {articles.length > 0 && (
                <div className="k-card p-4 text-sm space-y-1">
                  <p className="font-semibold">{articles.length} parcels listed in the bills</p>
                  <p className="k-muted">{matched.length} found in your orders · {statusChange} still show "on the way" and will become Delivered on the day India Post delivered them{missing > 0 ? ` · ${missing} not found here (no order with that tracking number)` : ''}.</p>
                  {held.length > 0 && <p className="k-muted">{held.length} parcels are Cancelled, Returned or in Claims here, so they are left as they are: {held.map(({ a, o }) => `${a.awb} (${o.status})`).join(', ')}.</p>}
                  {differ.length > 0 && <p className="k-muted">{differ.length} parcels have a different COD amount in your orders than India Post collected.</p>}
                  {lost.length > 0 && <details><summary className="cursor-pointer k-muted">Show the {lost.length} not found</summary><p className="text-xs mt-1 break-words">{lost.map((a) => `${a.awb} (₹${a.cod})`).join(', ')}</p></details>}
                </div>
              )}
              <p className="text-xs k-muted">Saving adds these bills to the ones already imported in this browser. The same invoice is never counted twice.</p>
            </>
          )}
        </div>

        {bills && (
          <div className="px-6 pb-6 flex justify-end gap-3">
            <button onClick={onClose} className="k-btn k-btn-ghost px-5 py-3 text-sm">Cancel</button>
            <button onClick={() => void save()} disabled={reading} className="k-btn k-btn-lime px-6 py-3 text-sm">{reading ? (progress || 'Saving…') : <><Check className="w-4 h-4" /> {bills.length ? `Save ${bills.length} bills` : 'Save'}{toFix.length ? ` and update ${toFix.length} parcels` : ''}</>}</button>
          </div>
        )}
      </div>
    </div>
  );
};
