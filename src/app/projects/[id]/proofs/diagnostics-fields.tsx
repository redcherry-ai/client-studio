'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { buttonStyles, cn, inputStyles } from '@/components/ui';
import { DEVICE_LABELS, DIAGNOSTICS_NOTICE, type Captured, type DeviceType } from '@/lib/diagnostics';
import { correctDiagnosticsAction } from './actions';

export type DiagState = {
  same: '' | 'yes' | 'no' | 'unsure'; device: string; browser: string; os: string; vw: string; vh: string; vwCaptured: boolean; steps: string;
};
export const emptyDiag = (): DiagState => ({ same: '', device: '', browser: '', os: '', vw: '', vh: '', vwCaptured: false, steps: '' });

/** What the server action receives. Which values were captured is re-checked on the server against the request itself. */
export function diagPayload(d: DiagState) {
  if (!d.same && !d.device && !d.browser && !d.os && !d.vw && !d.steps.trim()) return undefined;
  const w = Number(d.vw); const h = Number(d.vh);
  return {
    same_device: d.same === 'yes' ? true : d.same === 'no' ? false : null,
    device_type: (d.device || null) as DeviceType | null, browser: d.browser.trim() || null, os: d.os.trim() || null,
    viewport_width: w > 0 && h > 0 ? Math.round(w) : null, viewport_height: w > 0 && h > 0 ? Math.round(h) : null,
    viewport_captured: d.vwCaptured, steps: d.steps.trim() || null,
  };
}

function Inputs({ d, set, idp, autoNote }: { d: DiagState; set: (p: Partial<DiagState>) => void; idp: string; autoNote: boolean }) {
  return (
    <div className="space-y-2">
      {autoNote && <p className="text-xs text-ink-faint">Filled in from the browser you are using now. Please correct anything that is wrong.</p>}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`${idp}-device`} className="mb-1 block text-xs font-medium">Device</label>
          <select id={`${idp}-device`} value={d.device} onChange={(e) => set({ device: e.target.value })} className={cn(inputStyles, 'py-1.5 text-sm')}>
            <option value="">—</option>
            {(Object.keys(DEVICE_LABELS) as DeviceType[]).map((k) => <option key={k} value={k}>{DEVICE_LABELS[k]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${idp}-browser`} className="mb-1 block text-xs font-medium">Browser</label>
          <input id={`${idp}-browser`} value={d.browser} maxLength={100} onChange={(e) => set({ browser: e.target.value })} placeholder="e.g. Safari 18" className={cn(inputStyles, 'py-1.5 text-sm')} />
        </div>
        <div>
          <label htmlFor={`${idp}-os`} className="mb-1 block text-xs font-medium">Operating system</label>
          <input id={`${idp}-os`} value={d.os} maxLength={100} onChange={(e) => set({ os: e.target.value })} placeholder="e.g. iOS 18, Windows 11" className={cn(inputStyles, 'py-1.5 text-sm')} />
        </div>
        <div>
          <span className="mb-1 block text-xs font-medium">Window size (pixels)</span>
          <div className="flex items-center gap-1.5">
            <input aria-label="Window width" inputMode="numeric" value={d.vw} onChange={(e) => set({ vw: e.target.value.replace(/\D/g, '').slice(0, 5), vwCaptured: false })} className={cn(inputStyles, 'py-1.5 text-sm')} />
            <span className="text-ink-faint">×</span>
            <input aria-label="Window height" inputMode="numeric" value={d.vh} onChange={(e) => set({ vh: e.target.value.replace(/\D/g, '').slice(0, 5), vwCaptured: false })} className={cn(inputStyles, 'py-1.5 text-sm')} />
          </div>
        </div>
      </div>
      <div>
        <label htmlFor={`${idp}-steps`} className="mb-1 block text-xs font-medium">Steps to see the problem (optional)</label>
        <textarea id={`${idp}-steps`} rows={2} maxLength={4000} value={d.steps} onChange={(e) => set({ steps: e.target.value })} placeholder="e.g. Open the menu, then scroll down" className={cn(inputStyles, 'text-sm')} />
      </div>
    </div>
  );
}

/** Per-item device details in the feedback form. Nothing is filled in until the client says the problem was on this device. */
export function DiagnosticsFields({ idp, d, onChange, captured }: { idp: string; d: DiagState; onChange: (d: DiagState) => void; captured: Captured }) {
  const set = (p: Partial<DiagState>) => onChange({ ...d, ...p });
  const choose = (same: DiagState['same']) => {
    if (same === 'yes') {
      onChange({ ...d, same, device: captured.device_type ?? d.device, browser: captured.browser ?? d.browser, os: captured.os ?? d.os,
        vw: String(window.innerWidth), vh: String(window.innerHeight), vwCaptured: true });
    } else onChange({ ...d, same, ...(d.same === 'yes' ? { device: '', browser: '', os: '', vw: '', vh: '', vwCaptured: false } : {}) });
  };
  return (
    <details className="rounded-xl border border-line bg-surface p-3 text-sm" data-testid="diagnostics-fields">
      <summary className="cursor-pointer font-medium">Device and browser details <span className="font-normal text-ink-faint">(optional — helps us find website problems)</span></summary>
      <div className="mt-3 space-y-3">
        <fieldset>
          <legend className="mb-1 text-xs font-medium">Did you see this problem on the device you are using now?</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            {([['yes', 'Yes'], ['no', 'No, on another device'], ['unsure', 'Not sure']] as const).map(([v, l]) => (
              <label key={v} className="flex items-center gap-1.5"><input type="radio" name={`${idp}-same`} checked={d.same === v} onChange={() => choose(v)} />{l}</label>
            ))}
          </div>
        </fieldset>
        {d.same && <Inputs d={d} set={set} idp={idp} autoNote={d.same === 'yes'} />}
        <p className="text-xs text-ink-faint">{DIAGNOSTICS_NOTICE}</p>
      </div>
    </details>
  );
}

/** Lets the author (or a client manager) correct the details later. Corrections are kept alongside the originals. */
export function CorrectDiagnostics({ projectId, pkgId, itemId, current }: {
  projectId: string; pkgId: string; itemId: string;
  current: { same_device: boolean | null; device_type: string | null; browser: string | null; os: string | null; viewport_width: number | null; viewport_height: number | null; steps: string | null } | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [d, setD] = useState<DiagState>(() => ({
    same: current?.same_device === true ? 'yes' : current?.same_device === false ? 'no' : current ? 'unsure' : '',
    device: current?.device_type ?? '', browser: current?.browser ?? '', os: current?.os ?? '',
    vw: current?.viewport_width ? String(current.viewport_width) : '', vh: current?.viewport_height ? String(current.viewport_height) : '', vwCaptured: false, steps: current?.steps ?? '',
  }));
  if (!open) return <button type="button" className={cn(buttonStyles.ghost, 'mt-1 px-2 py-1 text-xs')} onClick={() => setOpen(true)}>{current ? 'Correct device details' : 'Add device details'}</button>;
  return (
    <div className="mt-2 space-y-2 rounded-lg border border-line bg-surface p-3" data-testid="correct-diagnostics">
      <fieldset>
        <legend className="mb-1 text-xs font-medium">Was this seen on the device you used to send the feedback?</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {([['yes', 'Yes'], ['no', 'No'], ['unsure', 'Not sure']] as const).map(([v, l]) => (
            <label key={v} className="flex items-center gap-1.5"><input type="radio" name={`fix-${itemId}-same`} checked={d.same === v} onChange={() => setD({ ...d, same: v })} />{l}</label>
          ))}
        </div>
      </fieldset>
      <Inputs d={d} set={(p) => setD({ ...d, ...p })} idp={`fix-${itemId}`} autoNote={false} />
      {msg && <p className="text-sm text-cherry-700">{msg}</p>}
      <div className="flex gap-2">
        <button type="button" disabled={pending} className={cn(buttonStyles.secondary, 'text-sm')} onClick={() => start(async () => {
          const r = await correctDiagnosticsAction(projectId, pkgId, itemId, diagPayload(d) ?? {});
          if (r?.ok) { setOpen(false); setMsg(null); router.refresh(); } else setMsg(r?.message ?? 'Not saved.');
        })}>{pending ? 'Saving…' : 'Save details'}</button>
        <button type="button" className={cn(buttonStyles.ghost, 'text-sm')} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}
