import { Redirect, useLocalSearchParams } from 'expo-router';

/** Legacy route, kept only so an old link still lands somewhere. Job steps are
 * handled on the manage-order screen. */
export default function TechnicianJobRedirect() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Redirect href={{ pathname: '/(technician)/manage-order', params: { id } } as any} />;
}
