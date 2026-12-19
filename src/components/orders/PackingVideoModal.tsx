import React, { useEffect, useRef, useState } from 'react';
import { X, Video, Square, Circle, Upload, MessageCircle, Loader2, RotateCcw, Check, CloudUpload, Send, CheckCheck } from 'lucide-react';
import type { Order } from '../../types';
import { DriveService } from '../../services/driveService';
import { DataService } from '../../services/dataService';
import { supabase } from '../../services/supabase';
import { prepareVideoForWhatsApp } from '../../utils/whatsappVideo';
import { VideoCache } from '../../services/videoCache';
import { WarrantyCard } from '../warranty/WarrantyCard';
import { warrantyCardProps, hasWarranty } from '../../utils/warrantyCardProps';

interface Props {
  order: Order;
  existingId?: string;
  /** Day the video was marked as sent to the customer (YYYY-MM-DD), if it was. */
  sentOn?: string;
  onClose: () => void;
  onSaved: (orderId: string, fileId: string) => void;
  onSent: (orderId: string, day: string | null) => void;
}

const pickMime = () => ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4;codecs=h264', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'].find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) || '';

/** Records the packing of one parcel, keeps it small, saves it to Google Drive and can send the link on WhatsApp. */
export const PackingVideoModal: React.FC<Props> = ({ order, existingId, sentOn: sentOnProp, onClose, onSaved, onSent }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<number | undefined>(undefined);
  const [phase, setPhase] = useState<'idle' | 'recording' | 'review' | 'saving' | 'done'>(existingId ? 'done' : 'idle');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [fileId, setFileId] = useState(existingId || '');
  const [clientId, setClientId] = useState('849677893282-if9r396ag0o2ng1hji4fr749m8edrkn3.apps.googleusercontent.com');
  const [needId, setNeedId] = useState(false);
  const [sending, setSending] = useState(false);
  const [camTick, setCamTick] = useState(0);
  const [previewFailed, setPreviewFailed] = useState(false);
  // the digital warranty card: drawn as a picture in the background so it is ready when Send is pressed
  const eligible = hasWarranty(order);
  const [attachCard, setAttachCard] = useState(true);
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardBlob, setCardBlob] = useState<Blob | null>(null);
  useEffect(() => {
    if (!eligible) return;
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        if (!cardRef.current) return;
        const { captureCanvas } = await import('../../utils/captureImage');
        const canvas = await captureCanvas(cardRef.current, 2);
        const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
        if (live && blob) setCardBlob(blob);
      } catch { /* the video still sends without the card */ }
    }, 700);
    return () => { live = false; window.clearTimeout(t); };
  }, [eligible, order.id]);
  const [lenses, setLenses] = useState<{ key: '0.5x' | '1x'; id: string }[]>([]);
  const [lens, setLens] = useState<'0.5x' | '1x' | ''>('');
  const [zoomCap, setZoomCap] = useState<{ min: number; max: number } | null>(null);

  const stopStream = () => { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; if (videoRef.current) videoRef.current.srcObject = null; };

  useEffect(() => {
    void DriveService.getClientId().then(setClientId);
    if (!existingId) void startCamera();
    if (existingId) void VideoCache.get(order.id).then((b) => { if (b) { setBlob(b); setPreviewUrl(URL.createObjectURL(b)); } });
    return () => { stopStream(); window.clearInterval(timer.current); };
  }, []);

  // the camera picture is attached whenever the picture box is on screen (it is rebuilt after a review)
  useEffect(() => {
    const v = videoRef.current; const st = streamRef.current;
    if (v && st && v.srcObject !== st) { v.srcObject = st; v.muted = true; void v.play().catch(() => {}); }
  }, [phase, camTick]);

  const [sentOn, setSentOn] = useState(sentOnProp || '');
  const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const markSent = async (on: boolean) => {
    const day = on ? todayIso() : null;
    setSentOn(day || '');
    onSent(order.id, day);
    await DataService.setVideoSent(order.id, day);
  };

  const deviceRef = useRef<string>('');

  /** Opens the camera. deviceId picks a lens (the 0.5x ultra wide or the 1x main camera); otherwise the back camera. */
  const startCamera = async (deviceId?: string, noSwitch = false) => {
    setError('');
    try {
      const wanted = deviceId ?? deviceRef.current;
      const video: MediaTrackConstraints = wanted
        ? { deviceId: { exact: wanted }, width: { ideal: 1280 }, height: { ideal: 720 } }
        : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } };
      if (streamRef.current) stopStream();
      const stream = await navigator.mediaDevices.getUserMedia({ video, audio: true });
      streamRef.current = stream;
      setCamTick((n) => n + 1);
      if (videoRef.current) { videoRef.current.srcObject = stream; videoRef.current.muted = true; void videoRef.current.play().catch(() => {}); }

      // lenses: the phone names them after permission is given ("Back Ultra Wide Camera" is the 0.5x)
      const track = stream.getVideoTracks()[0];
      const caps: any = (track as any).getCapabilities ? (track as any).getCapabilities() : {};
      setZoomCap(caps?.zoom ? { min: Number(caps.zoom.min), max: Number(caps.zoom.max) } : null);
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const ultra = devs.find((d) => /ultra/i.test(d.label));
      const main = devs.find((d) => /back/i.test(d.label) && !/ultra|tele|dual|triple/i.test(d.label));
      const list: { key: '0.5x' | '1x'; id: string }[] = [];
      if (ultra) list.push({ key: '0.5x', id: ultra.deviceId });
      if (main) list.push({ key: '1x', id: main.deviceId });
      setLenses(list);
      const now = track.getSettings().deviceId || '';
      if (ultra && now === ultra.deviceId) setLens('0.5x');
      else if (main && now === main.deviceId) setLens('1x');
      else {
        setLens(list.length ? '1x' : '');
        // a phone that opened a blended camera: use the plain 1x one so the picture is not zoomed in
        if (main && !noSwitch && !wanted) { deviceRef.current = main.deviceId; return await startCamera(main.deviceId, true); }
      }
      return true;
    } catch {
      setError('The camera did not open. Allow camera and microphone for this site, then try again.');
      return false;
    }
  };

  const pickLens = async (key: '0.5x' | '1x') => {
    if (phase !== 'idle') return;
    const track = streamRef.current?.getVideoTracks()[0];
    // phones that zoom the one camera (Android)
    if (zoomCap && track && (zoomCap.min <= 0.5 || key === '1x') && !lenses.length) {
      try { await track.applyConstraints({ advanced: [{ zoom: key === '0.5x' ? Math.max(zoomCap.min, 0.5) : 1 } as any] }); setLens(key); return; } catch { /* use the lens way */ }
    }
    const l = lenses.find((x) => x.key === key);
    if (!l) return;
    deviceRef.current = l.id;
    await startCamera(l.id, true);
  };

  const start = async () => {
    if (!streamRef.current && !(await startCamera())) return;
    const mime = pickMime();
    chunks.current = [];
    const rec = new MediaRecorder(streamRef.current!, { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 64_000 });
    // Packing video is the proof, so it is long and sharp (1.5 Mbps). Over 15.5 MB it is sent to the customer as a file; the recording stops by itself just under the 95 MB sending limit
    let total = 0;
    rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.current.push(e.data); total += e.data.size;
      if (total > 90 * 1024 * 1024 && rec.state === 'recording') { window.clearInterval(timer.current); rec.stop(); setNote('Stopped by itself: the video reached the largest size that can be sent.'); }
    };
    rec.onstop = () => {
      const b = new Blob(chunks.current, { type: (rec.mimeType || mime || 'video/mp4').split(';')[0] });
      setPreviewFailed(false); setBlob(b); setPreviewUrl(URL.createObjectURL(b)); setPhase('review'); stopStream(); void VideoCache.put(order.id, b);
    };
    rec.start(1000);
    recRef.current = rec;
    setSeconds(0); setPhase('recording');
    timer.current = window.setInterval(() => setSeconds((s) => s + 1), 1000);
  };

  const stop = () => { window.clearInterval(timer.current); recRef.current?.stop(); };
  const again = () => { setBlob(null); setPreviewUrl(''); setPhase('idle'); void startCamera(); };

  /** Saves the video to Google Drive and remembers it on the order. Returns true when it is saved. */
  const saveToDrive = async (vid: Blob): Promise<boolean> => {
    if (!clientId.trim()) { setNeedId(true); return false; }
    const ext = vid.type.includes('mp4') ? 'mp4' : 'webm';
    const id = await DriveService.upload(clientId.trim(), vid, `${order.id} - ${order.customer.name}.${ext}`);
    await DataService.setPackingVideo(order.id, id);
    setFileId(id); onSaved(order.id, id);
    return true;
  };

  const save = async () => {
    if (!blob) return;
    setPhase('saving'); setError('');
    try {
      if (!(await saveToDrive(blob))) { setPhase('review'); return; }
      setPhase('done');
      // CRM orders: the video goes to the customer straight after it is saved, no extra press
      if (/CRM:1/.test(order.notes || '') && !sentOn) void sendViaCrm(blob, true);
    } catch (e: any) {
      setError(e?.message || 'Could not save the video.'); setPhase('review');
    }
  };

  const saveClientId = async () => { await DriveService.setClientId(clientId); setNeedId(false); void save(); };

  // only phones keep the plain share list; computers and tablets get the Copy, Open chat, Cmd+V steps
  // the message: video + (Premium only) warranty and claim steps. The tracking number is sent from the Tracking section, not here.
  const buildMessage = () => {
    let m = `Hello ${order.customer.name}, this is the video of your ZAYLOW order being packed.`;
    if (hasWarranty(order)) {
      m += `\n\nWarranty: 1 year, valid until ${warrantyCardProps(order).warrantyPeriod}.\nIt covers manufacturer defects, not working or charging problems, and repair or replacement within 1 year. It does not cover drops, knocks or physical damage, or water or liquid damage.\n\nTo claim:\n1. Message us on WhatsApp with your order ID ${order.id}.\n2. Send a short video showing the problem.\n3. We check it and tell you the next step.`;
    }
    return `${m}\n\nThank you for shopping with us!`;
  };

  const isPhone = /iPhone|iPod|Android.+Mobile|Mobile.+Android/i.test(navigator.userAgent);
  const openChat = () => {
    const phone = (order.customer.phone || '').replace(/\D/g, '');
    const wa = phone.length === 10 ? '91' + phone : phone;
    const msg = buildMessage();
    window.open('https://wa.me/' + wa + '?text=' + encodeURIComponent(msg), '_blank');
    // opening the customer's chat means the video is being sent: mark it
    void markSent(true);
  };

  /** Brings a video saved earlier from Google Drive onto this device. Needs its own press, so the Send press keeps its user gesture. */
  const loadFromDrive = async (): Promise<Blob | null> => {
    setSending(true); setError('');
    try {
      const b = await DriveService.download(clientId.trim(), fileId);
      setBlob(b); setPreviewFailed(false); setPreviewUrl(URL.createObjectURL(b));
      void VideoCache.put(order.id, b);
      return b;
    } catch (e: any) {
      setError(e?.message || 'Could not get the video from Google Drive.');
      return null;
    } finally { setSending(false); }
  };

  const sendWhatsApp = async () => {
    setError(''); setNote('');
    // a saved video that is not on this device yet: bring it here first, then ask for one more press
    if (!blob) {
      const got = await loadFromDrive();
      if (got) setNote('The video is ready on this device. Press Send once more.');
      return;
    }
    const type = blob.type || 'video/mp4';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const file = new File([blob], `ZAYLOW packing ${order.id}.${ext}`, { type });
    const card = eligible && attachCard && cardBlob ? new File([cardBlob], `ZAYLOW Warranty Card ${order.id}.png`, { type: 'image/png' }) : null;
    const both = card && isPhone ? [file, card] : [file]; // a computer's Copy takes one file: the video. The card has its own Copy button
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    const files = nav.canShare?.({ files: both }) ? both : nav.canShare?.({ files: [file] }) ? [file] : null;
    if (nav.share && files) {
      try {
        await nav.share(isPhone ? { files, text: buildMessage() } : { files });
        if (isPhone) void markSent(true);
        return;
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        if (/user gesture/i.test(e?.message || '')) { setError('One more press needed. Press Send on WhatsApp again.'); return; }
      }
    }
    // this device would not hand the video to WhatsApp: a computer uses the steps below, a phone can try again
    if (isPhone) setError('WhatsApp could not take the video. Press Send on WhatsApp again, or record it again.');
    else setNote('Use the steps below: Copy, then Open chat, then paste.');
  };

  /** Sends the video (and the warranty card) straight to the customer through the WhatsApp CRM: no copy and paste. */
  const [crmSending, setCrmSending] = useState(false);
  const sendViaCrm = async (given?: Blob, alreadySaved = false) => {
    setError(''); setNote('');
    const vid = given || blob;
    if (!vid) { const got = await loadFromDrive(); if (got) setNote('The video is ready on this device. Press Send to customer once more.'); return; }
    setCrmSending(true);
    try {
      // the video must be in Google Drive too: if it is not saved yet, it is saved first
      if (!alreadySaved && !fileId) {
        if (!(await saveToDrive(vid))) { setCrmSending(false); return; }
        setPhase('done');
      }
      setNote('Preparing the video for WhatsApp...');
      const ready = await prepareVideoForWhatsApp(vid);
      setNote('');
      const form = new FormData();
      form.append('video', new File([ready], `ZAYLOW packing ${order.id}.mp4`, { type: ready.type || 'video/mp4' }));
      if (eligible && attachCard && cardBlob) form.append('card', new File([cardBlob], `warranty-${order.id}.png`, { type: 'image/png' }));
      form.append('orderId', order.id);
      form.append('phone', order.customer.phone || '');
      form.append('name', order.customer.name || '');
      form.append('text', buildMessage());
      const { data, error: fnErr } = await (supabase as any).functions.invoke('send-video-to-crm', { body: form });
      if (fnErr) {
        let msg = '';
        try { msg = (await fnErr.context?.json?.())?.error || ''; } catch { /* no body */ }
        throw new Error(msg || 'Could not reach the sending service. Use Send on WhatsApp instead.');
      }
      if (data?.error) throw new Error(data.error);
      await markSent(true);
      setNote(data?.warning || 'Sent to the customer on WhatsApp.');
    } catch (e: any) {
      setError(e?.message || 'Could not send. Use Send on WhatsApp instead.');
    } finally { setCrmSending(false); }
  };

  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const stage = phase === 'idle' || phase === 'recording' ? 'record' : 'send';
  const saved = !!fileId;
  const sentLabel = sentOn ? new Date(sentOn + 'T12:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '';

  /** One small status chip: done (green) or waiting (amber). */
  const Chip: React.FC<{ ok: boolean; text: string; action?: string; onAction?: () => void; busy?: boolean }> = ({ ok, text, action, onAction, busy }) => (
    <div className="flex items-center gap-2 rounded-full pl-3 pr-1.5 py-1 text-xs font-semibold" style={{ background: ok ? 'color-mix(in srgb, var(--lime) 20%, var(--card2))' : 'color-mix(in srgb, #f5a623 20%, var(--card2))' }}>
      {ok ? <Check className="w-3.5 h-3.5" /> : <span className="w-2 h-2 rounded-full" style={{ background: '#f5a623' }} />}
      <span>{text}</span>
      {action && <button type="button" onClick={onAction} disabled={busy} className="rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-60" style={{ background: 'var(--card)' }}>{busy ? <Loader2 className="w-3 h-3 animate-spin" /> : action}</button>}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" onClick={onClose}>
      <div className="k-card w-full sm:max-w-md max-h-[94vh] flex flex-col overflow-hidden !p-0" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Packing video">
        {/* header */}
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h3 className="text-lg font-bold k-display flex items-center gap-2"><Video className="w-5 h-5 k-lime-text" /> Packing video</h3>
            <p className="text-sm k-muted truncate">{order.customer.name} · <span className="font-mono">{order.id}</span></p>
          </div>
          <button onClick={onClose} aria-label="Close" className="k-btn k-btn-ghost w-9 h-9 shrink-0"><X className="w-4 h-4" /></button>
        </div>

        {/* body */}
        <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-3">
          <div className="rounded-2xl overflow-hidden bg-black aspect-[4/3] max-h-[42vh] w-full relative flex items-center justify-center">
            {stage === 'send' && previewUrl ? (
              <video key="review" src={previewUrl} controls playsInline onError={() => setPreviewFailed(true)} className="w-full h-full object-contain" />
            ) : stage === 'send' ? (
              <div className="text-center px-6 space-y-3">
                <p className="text-sm text-white/80">This video is saved in Google Drive. It is not on this device yet.</p>
                <button type="button" onClick={() => void loadFromDrive()} disabled={sending} className="k-btn k-btn-lime px-5 py-2.5 text-sm">{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />} Get the video</button>
              </div>
            ) : (
              <video key="live" ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            )}
            {phase === 'idle' && (lenses.length > 1 || (zoomCap && zoomCap.min <= 0.5)) && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-2">
                {(['0.5x', '1x'] as const).map((k) => (
                  <button key={k} type="button" onClick={() => void pickLens(k)} className="rounded-full px-4 py-2 text-sm font-bold" style={{ background: lens === k ? 'var(--lime)' : 'rgba(0,0,0,.55)', color: lens === k ? '#000' : '#fff' }}>{k}</button>
                ))}
              </div>
            )}
            {previewFailed && stage === 'send' && blob && (
              <div className="absolute inset-0 bg-black flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
                <p className="text-sm">Recorded ({(blob.size / 1048576).toFixed(1)} MB). This device cannot play the preview here, but the video is fine and will send.</p>
                <a href={previewUrl} target="_blank" rel="noreferrer" className="underline text-sm">Try to open the preview</a>
              </div>
            )}
            {phase === 'recording' && <span className="absolute top-3 left-3 flex items-center gap-2 rounded-full bg-black/60 text-white text-xs font-semibold px-3 py-1"><Circle className="w-3 h-3 fill-red-500 text-red-500 animate-pulse" /> {mm}</span>}
            {phase === 'idle' && !streamRef.current && <p className="absolute text-white/80 text-sm px-6 text-center">Opening the camera...</p>}
          </div>

          {stage === 'record' && <p className="text-sm k-muted">{phase === 'recording' ? 'Recording. Press Stop when the parcel is packed.' : 'Choose the lens, then press Record and pack the parcel in front of the camera.'}</p>}

          {stage === 'send' && (
            <div className="flex flex-wrap gap-2">
              <Chip ok text="Recorded" />
              <Chip ok={saved} text={saved ? 'Saved in Google Drive' : 'Not saved to Google Drive'} />
              <Chip ok={!!sentOn} text={sentOn ? `Sent ${sentLabel}` : 'Not sent'} action={sentOn ? 'Undo' : 'Mark sent'} onAction={() => void markSent(!sentOn)} />
            </div>
          )}

          {eligible && (
            <>
              <div aria-hidden="true" style={{ position: 'fixed', left: -10000, top: 0, pointerEvents: 'none' }}>
                <WarrantyCard innerRef={cardRef} {...warrantyCardProps(order)} size="thermal" productImage="/warranty-product-belt.png" />
              </div>
              {stage === 'send' && (
                <label className="flex items-center gap-3 rounded-xl k-card2 px-3 py-2.5 text-sm cursor-pointer">
                  <input type="checkbox" checked={attachCard} onChange={(e) => setAttachCard(e.target.checked)} className="w-4 h-4" style={{ accentColor: 'var(--lime)' }} />
                  <span className="flex-1"><b>Warranty card picture</b> goes with the video</span>
                  <span className="text-xs k-muted">{cardBlob ? 'Ready' : 'Getting ready...'}</span>
                </label>
              )}
            </>
          )}

          {needId && (
            <div className="rounded-xl k-card2 p-3 space-y-2">
              <p className="text-sm">Paste the Google client ID once. It is saved for every phone and computer.</p>
              <input value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="1234-abc.apps.googleusercontent.com" className="w-full rounded-lg k-card px-3 py-2 text-sm" />
              <button onClick={saveClientId} disabled={!clientId.trim()} className="k-btn k-btn-lime px-4 py-2 text-sm disabled:opacity-40">Save and upload</button>
            </div>
          )}

          {error && <p role="alert" className="rounded-xl p-3 text-sm font-medium" style={{ background: 'color-mix(in srgb, var(--bad) 16%, var(--card2))', color: 'var(--ink)' }}>{error}</p>}
          {note && <p role="status" className="rounded-xl p-3 text-sm" style={{ background: 'var(--card2)' }}>{note}</p>}

          {stage === 'send' && !isPhone && (
            <details open className="rounded-xl k-card2 p-3 text-sm">
              <summary className="font-semibold cursor-pointer">On this computer</summary>
              <ol className="list-decimal pl-5 mt-2 space-y-1 k-muted">
                <li>Press <b>Send on WhatsApp</b>, then click <b>Copy</b>.</li>
                <li>Press <b>Open chat</b>, then <b>Cmd+V</b> and <b>Enter</b>.</li>
                {eligible && <li>Press <b>Copy warranty card</b>, then <b>Cmd+V</b> and <b>Enter</b> in the chat.</li>}
              </ol>
              <div className="mt-3 grid grid-cols-1 gap-2">
                <button type="button" onClick={openChat} className="k-btn k-btn-ghost px-4 py-2.5 text-sm"><MessageCircle className="w-4 h-4" /> Open {order.customer.name}'s chat</button>
                {eligible && cardBlob && (
                  <button type="button" onClick={async () => { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardBlob })]); setError(''); setNote('Warranty card copied. Paste it in the chat with Cmd+V.'); } catch { setError('This browser could not copy the picture.'); } }} className="k-btn k-btn-ghost px-4 py-2.5 text-sm">Copy warranty card</button>
                )}
                {blob && <a href={previewUrl} download={`ZAYLOW packing ${order.id}.${blob.type.includes('mp4') ? 'mp4' : 'webm'}`} className="text-center text-xs underline k-muted">Download the video file (only if you need it)</a>}
              </div>
            </details>
          )}
        </div>

        {/* actions stay in view */}
        <div className="px-5 py-4 border-t k-rule space-y-2" style={{ background: 'var(--card)' }}>
          {phase === 'idle' && <button onClick={start} disabled={!streamRef.current} className="k-btn k-btn-lime px-5 py-3.5 text-base w-full disabled:opacity-50"><Circle className="w-4 h-4 fill-current" /> Record</button>}
          {phase === 'recording' && <button onClick={stop} className="k-btn px-5 py-3.5 text-base w-full text-white" style={{ background: 'var(--bad)' }}><Square className="w-4 h-4 fill-current" /> Stop</button>}
          {stage === 'send' && (
            <>
              <button onClick={() => void sendViaCrm()} disabled={crmSending || sending || phase === 'saving'} className="k-btn k-btn-lime px-5 py-3.5 text-base w-full disabled:opacity-60">{crmSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} {crmSending ? 'Sending...' : 'Send to customer (CRM)'}</button>
              <button onClick={sendWhatsApp} disabled={sending || crmSending || phase === 'saving'} className="k-btn k-btn-ghost px-4 py-3 text-sm w-full disabled:opacity-60">{sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />} Send on WhatsApp (by hand)</button>
              {!saved && blob && (
                <button onClick={save} disabled={phase === 'saving'} className="k-btn k-btn-ghost px-4 py-3 text-sm w-full disabled:opacity-60">
                  {phase === 'saving' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CloudUpload className="w-4 h-4" />} {phase === 'saving' ? 'Saving to Google Drive...' : 'Save to Google Drive'}
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button onClick={() => { setBlob(null); setPreviewUrl(''); setFileId(''); setPhase('idle'); setError(''); setNote(''); void startCamera(); }} className="k-btn k-btn-ghost px-4 py-3 text-sm"><RotateCcw className="w-4 h-4" /> Record again</button>
                <button onClick={onClose} className={`k-btn px-4 py-3 text-sm font-bold ${sentOn ? '' : 'k-btn-ghost'}`} style={sentOn ? { background: 'var(--ink)', color: 'var(--bg)' } : undefined}><CheckCheck className="w-4 h-4" /> Finish</button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
