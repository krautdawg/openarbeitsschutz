import { useEffect, useId, useRef, useState } from 'react';
import { Camera, File as FileIcon } from 'lucide-react';
import type { FileModule } from '../../../../shared/safety/common.ts';
import { useText } from '../../../lang/index.ts';
import { api, ApiError, uploadFile } from '../../../lib/api.ts';
import { useInstanceConfig, useMe } from '../../../lib/session.tsx';
import { scalePhoto } from './photo.ts';

export interface Proof { id: string; name: string }

/**
 * The upload place: bare primer until a proof covers it (DESIGN.md, "Upload place"). Uploads at once and hands the file id
 * to the form, which links it when it is saved. In the demo, where uploading is locked, it files the invented sample sheet.
 * `office`: also DOCX and XLSX, for own assessments only.
 */
export function ProofUpload({ module, label, value, onChange, office }: { module: FileModule; label: string; value: Proof | null; onChange: (proof: Proof) => void; office?: boolean }) {
  const tx = useText();
  const id = useId();
  const me = useMe().data;
  const demo = useInstanceConfig().data?.demo || me?.organization.isDemo;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [thumb, setThumb] = useState('');
  const [fresh, setFresh] = useState('');
  const here = tx(value && value.id === fresh ? 'safety.upload.ready' : 'safety.upload.here');
  useEffect(() => () => { if (thumb) URL.revokeObjectURL(thumb); }, [thumb]);

  async function file(send: () => Promise<Proof>, picture?: File) {
    setBusy(true);
    setError('');
    try {
      const proof = await send();
      setThumb(picture?.type.startsWith('image/') ? URL.createObjectURL(picture) : '');
      setFresh(proof.id);
      onChange(proof);
    } catch (err) {
      setError(`${tx('safety.upload.failed')} ${err instanceof ApiError ? [err.problem.title, err.problem.detail].filter(Boolean).join(' ') : ''}`.trim());
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  const take = async (f: File) => {
    const small = await scalePhoto(f);
    await file(() => uploadFile<Proof>('/safety-files', small, { module, name: small.name }), small);
  };
  const sample = () => file(() => api<Proof>(`/safety-files/sample?module=${module}`, { method: 'POST' }));

  return (
    <div className="drop" role="group" aria-label={label} aria-busy={busy}>
      <div className="drop-place">
        <span className="bare">{tx('safety.upload.missing')}</span>
        {!demo && <span className="cta" id={`${id}-cta`}><Camera size={20} aria-hidden />{tx(busy ? 'safety.upload.busy' : 'safety.upload.take')}</span>}
        {value && (
          <div className="sheet-on" key={value.id}>
            {thumb ? <img src={thumb} alt={tx('safety.upload.preview')} /> : <FileIcon size={32} aria-hidden />}
            <p><small>{here}</small> <b>{value.name}</b>{!demo && <small id={`${id}-again`}>{tx('safety.upload.again')}</small>}</p>
          </div>
        )}
        {!demo && <input ref={input} type="file" aria-labelledby={value ? `${id}-again` : `${id}-cta`} aria-describedby={`${id}-hint`} disabled={busy} accept={`application/pdf,image/jpeg,image/png${office ? ',.docx,.xlsx' : ''}`} onChange={(e) => { const f = e.target.files?.[0]; if (f) void take(f); }} />}
      </div>
      <p id={`${id}-hint`} className="hint">{tx(demo ? 'safety.upload.demo' : office ? 'safety.upload.hintOffice' : 'safety.upload.hint')}</p>
      {demo && <div><button type="button" className="btn" disabled={busy} onClick={() => void sample()}>{tx('safety.upload.sample')}</button></div>}
      {value && <p><a href={`/api/v1/safety-files/${value.id}?inline=true`} target="_blank" rel="noreferrer">{tx('safety.upload.open')}: {value.name}</a></p>}
      <p role="status" className="sr-only">{busy ? tx('safety.upload.busy') : value ? `${here} ${value.name}` : ''}</p>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
    </div>
  );
}
