import type { Message } from '@open-rocket-chat/client-sdk';
import { describe, expect, it } from 'vitest';

import { parseRecord } from '../auto-decrypt';

const record = (aesCiphertext: string) => ({
  manifest: {
    schema: 'tasra-encrypt/v2',
    recordId: 'r1',
    title: 'hello',
    version: 1,
    documentSha256: '00',
    chainId: 43113,
    keyRegistry: '0x45F432aB5709e9920b5ec349D29663D7200A8C39',
    slotId: `0x${'ab'.repeat(32)}`,
  },
  envelope: { encryptedAesKey: 'AAAA', aesCiphertext, epoch: 0 },
});

const message = (text: string) => ({ text }) as Message;

describe('parseRecord', () => {
  it('takes an encrypted text message', () => {
    expect(
      parseRecord(message(JSON.stringify(record('QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo='))))?.manifest.recordId,
    ).toBe('r1');
  });

  it('leaves an encrypted file to the file path: its ciphertext is the uploaded blob', () => {
    expect(parseRecord(message(JSON.stringify(record(''))))).toBeNull();
  });

  it('ignores plain text', () => {
    expect(parseRecord(message('hello'))).toBeNull();
  });
});
