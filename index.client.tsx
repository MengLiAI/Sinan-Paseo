import type { PluginClientContext, PluginSidebarItemProps } from '@getpaseo/plugin/client';
import { SidebarRow } from '@getpaseo/plugin/client/ui';
import { DispatchScreen } from './client/screen.tsx';

const screenId = 'dispatch';
const title = '司南';

function DispatchItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Compass" label={title} active={currentScreen?.screenId === screenId}
    onPress={() => openScreen({ screenId })} />;
}

export default function contribute(client: PluginClientContext) {
  const screen = client.addScreen({ id: screenId, title, Component: DispatchScreen });
  const item = client.addSidebarHeaderItem({ id: screenId, title, Component: DispatchItem });
  return async () => {
    await item();
    await screen();
  };
}
