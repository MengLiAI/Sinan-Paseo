import { useHosts, useRpc, type PluginScreenProps } from '@getpaseo/plugin/client';
import { ScrollView, SettingsAction, SettingsInput, SettingsRow, SettingsSection,
  SettingsSelect, TextInput } from '@getpaseo/plugin/client/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { finish, listEnvironments, listTasks, locate, messages, recommend, recover, runtime, submit,
  type Recommendation, type Task } from '../shared/contracts.ts';
import { Handoff } from './handoff.tsx';
import { openSession } from './open.ts';

const labels = { manual: '手动选择', recommend: '智能推荐', auto: '自动分配' };
const names = { trial: '试用环境', connected: 'Codex · 真实环境', offline: '离线演示' };
const status = {
  creating: '创建中', created: '已派单', completed: '已结束', waiting: '等待中',
  blocked: '已暂停', uncertain: '待核实', failed: '未发出',
};
const fallback = {
  offline: '设备离线', unpaired: '需要管理员发放的执行端凭据',
  unsupported: '当前设备不支持跳转', navigationFailed: '跳转失败',
};

export function DispatchScreen({ navigation, layout, theme }: PluginScreenProps) {
  const hosts = useHosts();
  const info = useRpc(runtime);
  const environments = useRpc(listEnvironments);
  const tasks = useRpc(listTasks);
  const send = useRpc(submit);
  const find = useRpc(locate);
  const suggest = useRpc(recommend);
  const verify = useRpc(recover);
  const complete = useRpc(finish);
  const [choices, setChoices] = useState<Awaited<ReturnType<typeof environments>>>([]);
  const [records, setRecords] = useState<Task[]>([]);
  const [inbox, setInbox] = useState(false);
  const [showInbox, setShowInbox] = useState(false);
  const [kind, setKind] = useState<keyof typeof names>();
  const [selected, setSelected] = useState('');
  const [mode, setMode] = useState<Task['mode']>('manual');
  const [chosen, setChosen] = useState('');
  const [advice, setAdvice] = useState<Recommendation>();
  const [title, setTitle] = useState('');
  const [formId, setFormId] = useState(0);
  const [showTasks, setShowTasks] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [notice, setNotice] = useState('正在读取执行环境');
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState('');
  const [limit, setLimit] = useState(12);
  const active = useRef(false);
  const pendingId = useRef('');
  const projects = [...new Set(choices.map(c => c.project))];
  const project = selected || projects[0] || '';
  const options = choices.filter(c => c.project === project && c.enabled);
  // 真实模式必须明确选中账号。刷新后原账号消失时，草稿不能自动转给其他账号。
  const alias = options.some(c => c.alias === chosen) ? chosen : kind === 'connected' ? '' : options[0]?.alias || '';
  const needsAccount = mode === 'manual' && !alias;
  const autoAllowed = !!options[0]?.automatic;
  const awaiting = choices.filter(c => c.project === project && c.account === 'pending');
  const blocked = choices.filter(c => c.project === project && c.account === 'blocked');
  const accountNames = (items: typeof choices) => items.map(item => item.alias).join('、');
  const suggested = advice?.status === 'suggested' ? advice.alias : undefined;
  const preview = mode === 'recommend' && !suggested;
  const colors = theme.colors;
  const spacing = layout.compact ? 12 : 24;

  function resetForm() {
    setTitle('');
    setPrompt('');
    setFormId(value => value + 1);
    setShowTasks(true);
  }

  const run = useCallback(async (operation: () => Promise<string>) => {
    if (active.current) return;
    active.current = true;
    setBusy(true);
    try {
      const message = await operation();
      const [settings, selection, entries] = await Promise.all([info({}), environments({}), tasks({})]);
      setKind(settings.kind);
      setInbox(settings.inbox === true);
      setChoices(selection);
      setRecords(entries.reverse());
      const original = pendingId.current && entries.find(task => task.requestId === pendingId.current);
      if (original) {
        pendingId.current = '';
        setAdvice(undefined);
        if ('address' in original) resetForm();
        setShowTasks(true);
        setNotice('已找回原请求 · ' + status[original.status]);
      } else {
        setNotice(message);
      }
      setNeedsRefresh(false);
    } catch {
      setNeedsRefresh(true);
      setNotice('未收到完整响应，请先刷新核对原请求 ' + pendingId.current);
    } finally {
      active.current = false;
      setBusy(false);
    }
  }, [environments, tasks, info]);

  const refresh = useCallback(() => run(async () => '已同步共享任务'), [run]);
  useEffect(() => { void refresh(); }, [refresh]);

  function clearSelection() { setAdvice(undefined); setConfirmEnd(''); }
  function dispatch() {
    if (needsAccount) return;
    void run(async () => {
      if (preview) {
        const result = await suggest({ project });
        setAdvice(result);
        return result.status === 'suggested' ? '确认后会再次核验目标' : messages[result.reason];
      }
      pendingId.current ||= 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      const result = await send({
        project, prompt, mode, requestId: pendingId.current,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(mode === 'auto' ? {} : { alias: suggested ?? alias }),
      });
      pendingId.current = '';
      clearSelection();
      if (!('address' in result)) return messages[result.reason];
      resetForm();
      return '已派给 ' + result.alias + '，在下方打开原会话';
    });
  }

  function open(requestId: string) {
    void run(async () => {
      const result = await openSession(find, requestId, {
        hosts: kind === 'offline' ? [] : hosts, ...(navigation ? { navigation } : {}),
      });
      if (result.status === 'unavailable') return messages[result.reason];
      if (result.status === 'requested') return '已请求打开 ' + result.alias + ' 的会话';
      const { serverId, workspaceId, agentId } = result.address;
      if (kind === 'connected' && result.reason === 'unpaired') {
        return '使用管理员发放的凭据添加执行端 ' + result.alias + '，再打开原会话';
      }
      return [fallback[result.reason], result.alias, serverId, workspaceId, agentId].join(' · ');
    });
  }

  function change(task: Task) {
    const { requestId } = task;
    if (task.status === 'created' && confirmEnd !== requestId) {
      setConfirmEnd(requestId);
      return;
    }
    void run(async () => {
      setConfirmEnd('');
      const result = await (task.status === 'uncertain' ? verify : complete)({ requestId });
      return result.status === 'unavailable' ? messages[result.reason]
        : task.status === 'uncertain' ? '已找回原会话' : '已释放占用，仍可查看原会话';
    });
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.surface0 }}
      contentContainerStyle={{ padding: spacing, gap: 16, width: '100%', maxWidth: 820, alignSelf: 'center' }}>
      {showInbox && inbox ? <Handoff theme={theme} back={() => setShowInbox(false)} /> : <>
      <SettingsSection title={kind ? names[kind] : '司南'}>
        <SettingsAction label={notice} hint={kind === 'connected' ? '中枢任务使用所选账号的订阅'
          : '只使用示例内容。模拟端不调用 Codex，原生会话会保留消息'}
          actionLabel={busy ? '处理中' : '刷新'} onPress={refresh} disabled={busy} />
      </SettingsSection>
      {kind === 'connected' && <SettingsSection title={'账号 · 已核验 ' + options.length + ' / ' + (options.length + awaiting.length + blocked.length)}>
        {!!options.length && <SettingsRow label={'已核验　' + accountNames(options)} hint="派单前会再次核对身份和模型" />}
        {!!awaiting.length && <SettingsRow label={'待登录　' + accountNames(awaiting)} hint="账号持有人完成登录后刷新" />}
        {!!blocked.length && <SettingsRow label={'已暂停　' + accountNames(blocked)} hint="请检查执行端连接与账号绑定" />}
      </SettingsSection>}
      {inbox && <SettingsAction label="家里 Windows" hint="仅投递文本，由 Windows 用户确认"
        actionLabel="写待办" disabled={busy} onPress={() => setShowInbox(true)} />}
      {!!projects.length && <SettingsAction label={'共享任务 · ' + records.length}
        actionLabel={showTasks ? '新建任务' : '查看任务'} disabled={busy}
        onPress={() => { setConfirmEnd(''); setShowTasks(!showTasks); if (!showTasks) void refresh(); }} />}
      {!showTasks && !!projects.length && (kind !== 'connected' || !!options.length) && <SettingsSection title={'新任务 · ' + project}>
        {projects.length > 1 && <SettingsSelect label="项目" value={project} disabled={busy}
          options={projects.map(value => ({ label: value, value }))}
          onValueChange={value => { setSelected(value); setChosen(''); setMode('manual'); clearSelection(); }} />}
        <SettingsSelect label="分配方式" value={mode} disabled={busy}
          options={(Object.keys(labels) as Task['mode'][]).filter(value => autoAllowed || value !== 'auto')
            .map(value => ({ label: labels[value], value }))}
          onValueChange={value => { setMode(value); clearSelection(); }} />
        {mode === 'manual' && !!options.length && <SettingsSelect label="执行环境" value={alias}
          options={[...(!alias ? [{ label: '请选择账号', value: '' }] : []),
            ...options.map(c => ({ label: c.alias, value: c.alias }))]} disabled={busy}
          onValueChange={setChosen} />}
        <SettingsInput key={formId} label="任务名称" placeholder="可选，便于跨设备查找"
          initialValue={title} onChangeText={setTitle} disabled={busy} />
        <TextInput accessibilityLabel="任务内容" placeholder="输入任务内容" placeholderTextColor={colors.foregroundMuted}
          value={prompt} multiline editable={!busy} onChangeText={(text: string) => { setPrompt(text); setAdvice(undefined); }}
          style={{ minHeight: 96, padding: 12, borderRadius: 8, color: colors.foreground,
            backgroundColor: colors.surface1, fontSize: 14, lineHeight: 22, textAlignVertical: 'top' }} />
        <SettingsAction label={suggested ? '推荐 ' + suggested : !options.length ? '项目暂无启用的环境'
          : mode === 'auto' ? '只分配给可用环境' : labels[mode]}
          hint={title.length > 80 ? '任务名称最多 80 个字符' : prompt.length > 32000 ? '任务内容最多 32000 个字符'
            : advice?.status === 'suggested' ? advice.explanation : '同一写入目标一次只接一项任务'}
          actionLabel={preview ? '查看推荐' : suggested ? '确认派单' : '创建任务'} onPress={dispatch}
          disabled={busy || needsRefresh || needsAccount || !options.length || !prompt.trim() || prompt.length > 32000 || title.length > 80} />
      </SettingsSection>}
      {showTasks && <>
        {!busy && !records.length && <SettingsRow label="暂无任务" hint="创建任务后，在这里打开或核对原会话" />}
        {records.slice(0, limit).map(task => (
          <SettingsSection key={task.requestId} title={task.title || task.project + ' · ' + task.requestId.slice(-6)}>
            <SettingsAction label={[task.alias, labels[task.mode], status[task.status]].join(' · ')}
              hint={[new Date(task.createdAt).toLocaleString(), 'reason' in task ? messages[task.reason] : task.decision].join(' · ')}
              actionLabel={task.status === 'uncertain' ? '核对原请求' : 'address' in task ? '打开会话' : '刷新'}
              onPress={() => task.status === 'uncertain' ? change(task) : 'address' in task ? open(task.requestId) : void refresh()}
              disabled={busy} />
            {task.status === 'created' && <SettingsAction label={confirmEnd === task.requestId
              ? '请确认写入已结束，再释放占用' : '任务结束后释放占用'}
              actionLabel={confirmEnd === task.requestId ? '确认结束' : '结束任务'}
              onPress={() => change(task)} disabled={busy} />}
          </SettingsSection>
        ))}
        {limit < records.length && <SettingsAction label="更早的任务" actionLabel="加载更多"
          onPress={() => setLimit(limit + 12)} />}
      </>}
      </>}
    </ScrollView>
  );
}
