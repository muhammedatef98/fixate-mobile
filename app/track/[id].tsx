import { Redirect, useLocalSearchParams } from 'expo-router';

/** Legacy route, kept only so an old link still lands somewhere. The real order
 * timeline lives on the order details screen. */
export default function TrackOrderRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/order-details', params: { id } } as any} />;
}
