import type { PluginHostNavigationActions, PluginHostSummary } from '@getpaseo/plugin/client';
import type { Location } from '../shared/contracts.ts';

export interface Device {
  hosts: readonly Pick<PluginHostSummary, 'serverId' | 'status'>[];
  navigation?: Pick<PluginHostNavigationActions, 'openAgent'>;
}

export async function openSession(
  locate: (input: { requestId: string }) => Promise<Location>,
  requestId: string,
  device: Device,
) {
  const location = await locate({ requestId });
  if (location.status !== 'ready') return location;
  const { serverId, agentId } = location.address;
  const host = device.hosts.find(item => item.serverId === serverId);
  const manual = (reason: 'unpaired' | 'offline' | 'unsupported' | 'navigationFailed') =>
    ({ ...location, status: 'manual', reason } as const);

  if (!host) return manual('unpaired');
  if (host.status !== 'online') return manual('offline');
  if (!device.navigation) return manual('unsupported');
  try {
    await device.navigation.openAgent({ serverId, agentId });
    // Paseo 的 openAgent 返回 void。此处只能确认已发出导航指令。
    return { ...location, status: 'requested' } as const;
  } catch {
    return manual('navigationFailed');
  }
}
