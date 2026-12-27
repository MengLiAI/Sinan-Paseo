import { defineRpc, defineSettings } from '@getpaseo/plugin';
import { z } from 'zod';

export const address = z.ipv4().refine(value => {
  const [a, b] = value.split('.').map(Number);
  return a === 100 && b! >= 64 && b! <= 127;
});
export const config = defineSettings({
  id: 'inbox', version: 1, scope: 'host',
  schema: z.strictObject({ ip: z.union([z.literal(''), address]).default('') }),
});
export const receive = defineRpc({
  name: 'inbox.receive', input: z.strictObject({}),
  output: z.strictObject({ text: z.string().max(4000).nullable() }),
});
