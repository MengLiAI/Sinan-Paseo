import { useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { SettingsAction, SettingsRow, SettingsSection, TextInput } from '@getpaseo/plugin/client/ui';
import { useEffect, useRef, useState } from 'react';
import { handoff, handoffText } from '../shared/contracts.ts';

export function Handoff({ theme, back }: { theme: PluginScreenProps['theme']; back(): void }) {
  const call = useRpc(handoff);
  const [item, setItem] = useState<Awaited<ReturnType<typeof call>>>();
  const [text, setText] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  const colors = theme.colors;

  async function change(action: Parameters<typeof call>[0]) {
    if (active.current) return;
    setBusy(true);
    active.current = true;
    try {
      const result = await call(action);
      setItem(result);
      if (action.type === 'post' && result?.id === action.id) {
        setText('');
        setNotice('已放入收件箱，请在 Windows 上取任务');
      } else if (result) {
        setNotice('已有待办，未覆盖原内容');
      } else {
        setNotice(action.type === 'cancel' ? '已撤回，已取走的副本仍会保留' : '');
      }
    } catch {
      setItem(undefined);
      setNotice('未能确认投递状态，请刷新');
    } finally { active.current = false; setBusy(false); }
  }
  useEffect(() => { void change({ type: 'status' }); }, []);
  useEffect(() => {
    if (!item) return;
    const timer = setTimeout(() => { void change({ type: 'status' }); }, Math.max(30_000, Math.min(900_000, item.expires - Date.now() + 500)));
    return () => clearTimeout(timer);
  }, [item]);

  return <SettingsSection title="家里 Windows">
    <SettingsAction label="本人在 Windows 上确认" actionLabel="返回中枢" disabled={busy} onPress={back}
      hint="仅发送待办文本。Windows 不自动执行，也不回传文件或结果" />
    {!!notice && <SettingsRow label={notice} />}
    {!!item && <SettingsAction label={'待办保留至 ' + new Date(item.expires).toLocaleTimeString()}
      hint="在 Windows 的 Paseo 打开「司南收件箱」" actionLabel="撤回" disabled={busy}
      onPress={() => void change({ type: 'cancel', id: item.id })} />}
    {item === null && <>
      <TextInput accessibilityLabel="待办内容" value={text} onChangeText={setText} editable={!busy}
        multiline placeholder="写下任务，不要包含密码或敏感信息" placeholderTextColor={colors.foregroundMuted}
        style={{ minHeight: 112, padding: 12, borderRadius: 8, fontSize: 14, color: colors.foreground,
          backgroundColor: colors.surface1 }} />
      <SettingsAction label="保留 15 分钟" hint="限 4000 个字符。中枢重启后清空"
        actionLabel="放入收件箱" disabled={busy || !handoffText.safeParse(text).success}
        onPress={() => void change({ type: 'post', id: 'win-' + Date.now() + '-' + Math.random().toString(36).slice(2), text })} />
    </>}
    {item !== null && <SettingsAction label="查看当前状态" actionLabel="刷新" disabled={busy}
      onPress={() => void change({ type: 'status' })} />}
  </SettingsSection>;
}
