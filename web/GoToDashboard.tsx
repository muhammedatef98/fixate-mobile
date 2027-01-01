import React from 'react';
import { Redirect } from 'expo-router';

/** The home address, and any address that is not an admin screen. */
export default function GoToDashboard() {
  return <Redirect href="/admin" />;
}
