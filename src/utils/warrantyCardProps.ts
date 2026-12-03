import type { Order } from '../types';

const pad = (n: number) => String(n).padStart(2, '0');
const ddmmyyyy = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;

/** Same card text as the printed warranty card: the purchase day, the end day and the proper product name. */
export const warrantyCardProps = (o: Order) => {
  const bought = o.date ? new Date(o.date) : new Date();
  const start = Number.isNaN(bought.getTime()) ? new Date() : bought;
  let end: Date;
  if (o.warrantyEnd && !Number.isNaN(new Date(o.warrantyEnd).getTime())) end = new Date(o.warrantyEnd);
  else { end = new Date(start); end.setFullYear(end.getFullYear() + 1); }
  const n = (o.item?.productName || '').toLowerCase();
  const productName = /premium/.test(n) ? 'Period Cramps Relief Massager Premium' : /massager|massage/.test(n) ? 'Period Cramps Relief Massager' : (o.item?.productName || '').trim() || 'Period Cramps Relief Massager';
  return { customerName: o.customer.name || '', purchaseDate: ddmmyyyy(start), warrantyPeriod: ddmmyyyy(end), productName, orderId: o.id };
};

/** Owner's rule: only the Premium massager has the 1-year warranty card. The normal one gets none. */
export const hasWarranty = (o: Order) => /premium/i.test(o.item?.productName || '');
