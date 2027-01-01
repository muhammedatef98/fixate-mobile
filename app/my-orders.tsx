import { Redirect } from 'expo-router';

/** Legacy route, kept only so an old link still lands on the orders tab. */
export default function MyOrdersRedirect() {
  return <Redirect href="/(customer)/orders" />;
}
