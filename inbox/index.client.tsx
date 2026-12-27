import { useRpc, useSettings, type PluginClientContext, type PluginScreenProps,
  type PluginSidebarItemProps } from '@getpaseo/plugin/client';
import { ScrollView, SettingsSection, SettingsRow, SettingsInput, SettingsAction,
  SidebarRow, TextInput, copyText } from '@getpaseo/plugin/client/ui';
import { useState } from 'react';
import { config, address, receive } from './shared/contracts.ts';

const title = '司南收件箱';
function Inbox({ theme, layout }: PluginScreenProps) {
  const settings = useSettings(config);
  const fetchItem = useRpc(receive);
  const [draft, setDraft] = useState<string>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const colors = theme.colors;
  if (settings.status !== 'ready') return <SettingsRow label={settings.status === 'loading'
    ? '正在读取设置' : '无法读取设置，请检查本机插件版本'} />;
  const ip = settings.values.ip;
  const input = draft ?? ip;
  async function read() {
    setBusy(true);
    setText('');
    setNotice('');
    try {
      const result = await fetchItem({});
      setText(result.text ?? '');
      if (!result.text) setNotice('暂无待办，内容可能已过期或撤回');
    } catch { setNotice('取任务失败，请检查私网和中枢授权'); }
    finally { setBusy(false); }
  }

  return <ScrollView style={{ flex: 1, backgroundColor: colors.surface0 }}
    contentContainerStyle={{ padding: layout.compact ? 12 : 24, gap: 16, maxWidth: 720, width: '100%', alignSelf: 'center' }}>
    <SettingsSection title={title}>
      {!ip || draft !== undefined ? <>
        <SettingsInput label="中枢私网地址" initialValue={ip} onChangeText={setDraft} placeholder="Tailscale IPv4" />
        <SettingsAction label="只保存中枢地址" hint="无需 Windows 或 Paseo 密码" actionLabel="保存"
          disabled={settings.saving || !address.safeParse(input.trim()).success}
          onPress={async () => {
            if (await settings.save({ ip: input.trim() }, settings.revision)) {
              setDraft(undefined); setText(''); setNotice('');
            } else setNotice('保存失败，请重新打开收件箱');
          }} />
        {ip && <SettingsAction label="保留原地址" actionLabel="取消" onPress={() => setDraft(undefined)} />}
      </> : <>
        <SettingsAction label="只接收纯文本" hint="请核对内容，确认后在本机新建会话并选择模型"
          disabled={busy} actionLabel={busy ? '正在获取' : '取任务'} onPress={read} />
        {!!text && <>
          <TextInput accessibilityLabel="待办原文" editable={false} multiline value={text}
            style={{ minHeight: 160, maxHeight: 400, fontSize: 14, padding: 12, borderRadius: 8,
              color: colors.foreground, backgroundColor: colors.surface1 }} />
          <SettingsAction label="仅复制到本机剪贴板" hint="不会自动运行，请勿粘贴到终端" actionLabel="复制文本"
            onPress={async () => {
              try { await copyText(text); setNotice('已复制，请在本机对话中确认后发送'); }
              catch { setNotice('无法写入剪贴板，请检查应用权限'); }
            }} />
        </>}
        <SettingsAction label={'中枢 · ' + ip} actionLabel="更改" disabled={busy} onPress={() => setDraft(ip)} />
      </>}
      {!!notice && <SettingsRow label={notice} />}
    </SettingsSection>
  </ScrollView>;
}

function Item({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow label={title} icon="Inbox" active={currentScreen?.screenId === 'inbox'}
    onPress={() => openScreen({ screenId: 'inbox' })} />;
}
export default function contribute(client: PluginClientContext) {
  const screen = client.addScreen({ id: 'inbox', title, Component: Inbox });
  const item = client.addSidebarHeaderItem({ id: 'inbox', title, Component: Item });
  return async () => { await item(); await screen(); };
}
