import React, { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import RootNavigator from './src/navigation/RootNavigator';

export default function App() {
  const [role, setRole] = useState(null);

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <RootNavigator role={role} onLogin={setRole} onLogout={() => setRole(null)} />
    </SafeAreaProvider>
  );
}
