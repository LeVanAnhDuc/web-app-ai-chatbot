'use client';

import { Loader2, TriangleAlertIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { cleanText, codePointLength, CUSTOM_NAME_MAX } from '@ai-chatbot/shared';
import { TextField, type FieldErrors } from '@/components/FormDialog';
import { LoginNotice } from '@/components/LoginNotice';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { usePluginErrorText } from '@/hooks/useAppLogin';
import { usePluginActions } from '@/hooks/usePlugins';
import { ApiError } from '@/libs/api';
import { loginDomain } from '@/libs/appLogin';

/**
 * Adds an app by its MCP address, then opens its page. One that needs a login is added first;
 * the dialog then says where that login is. Mount it to open it.
 */
export function AddPluginDialog({ onClose }: { onClose(): void }) {
  const [busy, setBusy] = useState(false);
  /** Where the login of the added app starts. */
  const [login, setLogin] = useState<string | null>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        {...(login === null && { 'aria-describedby': undefined })}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto min-[700px]:p-6"
        // A stray click beside the dialog must not throw away what was typed.
        onInteractOutside={(e) => e.preventDefault()}
      >
        {login === null ? (
          <AddPluginForm busy={busy} setBusy={setBusy} onLogin={setLogin} onCancel={onClose} />
        ) : (
          <LoginNotice address={login} onLater={onClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What can be told without the server, which alone judges the address. */
function validate(name: string, url: string): FieldErrors {
  const tooLong = codePointLength(name) > CUSTOM_NAME_MAX;
  return {
    name: name === '' ? 'REQUIRED' : tooLong ? 'NAME_INVALID' : undefined,
    url: url === '' ? 'REQUIRED' : undefined,
  };
}

function AddPluginForm({
  busy,
  setBusy,
  onLogin,
  onCancel,
}: {
  busy: boolean;
  setBusy(busy: boolean): void;
  onLogin(address: string): void;
  onCancel(): void;
}) {
  const t = useTranslations('plugins');
  const errorText = usePluginErrorText();
  const router = useRouter();
  const { add } = usePluginActions();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** True when a field is wrong; the first one takes the focus. */
  function show(found: FieldErrors): boolean {
    setErrors(found);
    const first = ['name', 'url'].find((field) => found[field]);
    if (first) form.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
    return first !== undefined;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setFailure(null);
    const app = { name: cleanText(name), url: url.trim() };
    if (show(validate(app.name, app.url))) return;
    setBusy(true);
    try {
      const { plugin, authorizationUrl } = await add(app);
      // The user went elsewhere in the meantime.
      if (!mounted.current) return;
      if (authorizationUrl === undefined) {
        // Stays busy until the page is gone.
        router.push(`/plugins/${plugin.id}`);
        return;
      }
      setBusy(false);
      // Nothing is wrong with what was typed: the app is there by now.
      if (loginDomain(authorizationUrl) === null) setFailure(t('addedNoLogin'));
      else onLogin(authorizationUrl);
    } catch (err) {
      setBusy(false);
      const fields = err instanceof ApiError ? err.body?.fields : undefined;
      if (!fields || !show(fields as FieldErrors)) setFailure(errorText(err));
    }
  }

  return (
    <>
      <DialogTitle className="mb-4">{t('addByAddress')}</DialogTitle>
      <form
        ref={form}
        onSubmit={(e) => void submit(e)}
        noValidate
        aria-busy={busy}
        className="flex flex-col gap-4"
      >
        <TextField
          name="name"
          label={t('nameLabel')}
          value={name}
          onChange={(value) => {
            setName(value);
            setErrors((old) => ({ ...old, name: undefined }));
          }}
          readOnly={busy}
          error={errors.name}
          // The sentence of this code is about the name of a skill.
          errorText={
            errors.name === 'NAME_INVALID' ? t('nameInvalid', { max: CUSTOM_NAME_MAX }) : undefined
          }
        />
        <TextField
          name="url"
          label={t('addressLabel')}
          value={url}
          onChange={(value) => {
            setUrl(value);
            setErrors((old) => ({ ...old, url: undefined }));
          }}
          readOnly={busy}
          address
          error={errors.url}
          hint={t('addressHint')}
        />
        <div className="bg-destructive-tint border-destructive flex gap-2.5 rounded-md border-l px-4 py-3 text-sm">
          <TriangleAlertIcon
            aria-hidden="true"
            className="text-destructive mt-0.5 size-4 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-medium">{t('uncheckedTitle')}</p>
            <p>{t('uncheckedBody')}</p>
          </div>
        </div>
        {/* The button says it too, but the focus may be in a field. */}
        <p role="status" className="sr-only">
          {busy && t('adding')}
        </p>
        {failure && (
          <p role="alert" className="text-destructive text-sm">
            {failure}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            // Not `disabled`: that would drop the focus while it runs.
            aria-disabled={busy}
            className="aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          >
            {busy && (
              <Loader2 aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            )}
            {t(busy ? 'adding' : 'addSubmit')}
          </Button>
        </div>
      </form>
    </>
  );
}
