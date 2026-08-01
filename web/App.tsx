import React, { useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import RootNavigator from './src/navigation/RootNavigator';
import type { CareSession, Language } from './src/types';

export default function App() {
  const [session, setSession] = useState<CareSession | null>(null);

  const updateLanguage = (preferredLanguage: Language) => {
    setSession((current) => (current ? { ...current, preferredLanguage } : current));
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <RootNavigator
        session={session}
        onStart={setSession}
        onChangeLanguage={updateLanguage}
        onReset={() => setSession(null)}
      />
    </SafeAreaProvider>
  );
}
