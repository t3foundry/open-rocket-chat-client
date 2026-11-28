import type { Message } from '@open-rocket-chat/client-sdk';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';

import { isChannelBalanceError } from '@/features/tasra/channel-unwrap';
import { decryptMessage } from '@/features/tasra/crypto';
import { decryptedCache } from '@/features/tasra/decrypt-cache';
import { decryptFailures } from '@/features/tasra/decrypt-failures';
import type { EncryptedRecord } from '@/features/tasra/detect';
import { useTasraSession } from '@/features/tasra/tasra-provider';
import { Icons } from '@/ui/icon';
import { MessageBody } from './message-body';

type DecryptState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'decrypted'; text: string }
  | { status: 'error'; error: string; balance: boolean };

/**
 * The body of a Tasra-encrypted text message, wherever it is shown (the
 * timeline, a thread).
 *
 * The plaintext normally arrives through the decrypted cache, filled by
 * `useAutoDecryptTasra` running over the same messages; this component only
 * reads it. A failure recorded by the auto-decrypter is shown with a retry,
 * which decrypts this one message on demand.
 */
export const EncryptedMessageText = ({
  record,
  tasraSlot,
  message,
  onOpenRoom,
  className,
}: {
  /** The parsed record, or null for a body that looks encrypted but does not parse. */
  record: EncryptedRecord | null;
  tasraSlot: `0x${string}` | null | undefined;
  message: Pick<Message, 'mentions' | 'channels'>;
  onOpenRoom: (roomId: string) => void;
  className?: string;
}) => {
  const { t } = useTranslation('messages');
  const tasraSession = useTasraSession();
  const [decryptState, setDecryptState] = useState<DecryptState>({ status: 'idle' });

  // Subscribe to cache changes so auto-decrypted text appears without a click.
  const cachedPlaintext = useSyncExternalStore(
    decryptedCache.subscribe,
    () => {
      if (!record) return null;
      const cached = decryptedCache.get(record.manifest.recordId);
      return cached && cached.version >= record.manifest.version ? cached.text : null;
    },
    () => null,
  );

  // Why the auto-decrypter gave up on this message, if it did. Without this the
  // message would read "Decrypting…" for ever.
  const autoFailure = useSyncExternalStore(
    decryptFailures.subscribe,
    () => (record ? (decryptFailures.get(record.manifest.recordId) ?? null) : null),
    () => null,
  );
  // What the body shows as the failure: the user's own attempt, else the automatic one.
  const decryptFailure =
    decryptState.status === 'error'
      ? decryptState
      : decryptState.status === 'idle' && autoFailure
        ? { error: autoFailure.message, balance: autoFailure.balance }
        : null;

  const handleDecrypt = useCallback(async () => {
    if (!record || !tasraSlot) return;

    setDecryptState({ status: 'loading' });

    try {
      const text = await decryptMessage(record, tasraSlot, { unwrapDataKey: tasraSession.unwrapDataKey });
      decryptedCache.set(record.manifest.recordId, { text, version: record.manifest.version });
      decryptFailures.remove(record.manifest.recordId);
      setDecryptState({ status: 'decrypted', text });
    } catch (decryptError) {
      // The reason is surfaced here (not just swallowed) because every failure
      // mode maps to "cannot decrypt" but each has a distinct cause worth
      // diagnosing: a refused credential, an unreachable verifier agent, an
      // envelope invariant failure, an AES-GCM auth failure, and so on.
      console.error('[tasra] decrypt failed:', decryptError);
      console.error('[tasra] operation signer address:', tasraSession.signer.address);
      console.error('[tasra] holder DID:', tasraSession.identity.did);
      setDecryptState({
        status: 'error',
        error: decryptError instanceof Error ? decryptError.message : 'Unknown error',
        balance: isChannelBalanceError(decryptError),
      });
    }
  }, [record, tasraSlot, tasraSession]);

  const plaintext = cachedPlaintext ?? (decryptState.status === 'decrypted' ? decryptState.text : null);

  if (plaintext !== null) {
    return (
      <MessageBody
        text={plaintext}
        mentions={message.mentions}
        channels={message.channels}
        onOpenRoom={onOpenRoom}
        {...(className ? { className } : {})}
      />
    );
  }

  if (decryptState.status === 'loading') {
    return <p className="text-content-muted italic">{t('tasra.decrypting')}</p>;
  }

  if (decryptFailure) {
    return (
      <div className="flex flex-col gap-1">
        <p className="text-content-muted italic">
          {decryptFailure.balance
            ? t('tasra.balanceExhausted')
            : `${t('tasra.cannotDecrypt')}${decryptFailure.error ? ` — ${decryptFailure.error}` : ''}`}
        </p>
        <button
          type="button"
          onClick={() => void handleDecrypt()}
          className="text-content-muted hover:text-content flex items-center gap-1 text-xs italic transition-colors"
        >
          <Icons.private size={12} />
          {t('tasra.retry')}
        </button>
      </div>
    );
  }

  return (
    <p className="text-content-muted flex items-center gap-1.5 italic">
      <Icons.private size={14} />
      {t('tasra.decrypting')}
    </p>
  );
};
