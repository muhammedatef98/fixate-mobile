import { Redirect, useLocalSearchParams } from 'expo-router';

/** Legacy route, kept only so an old link still lands somewhere. Conversations
 * live at /chat/[id]. */
export default function ChatRedirect() {
  const { id, orderId } = useLocalSearchParams<{ id?: string; orderId?: string }>();
  return <Redirect href={{ pathname: '/chat/[id]', params: { id: id ?? orderId } } as any} />;
}
