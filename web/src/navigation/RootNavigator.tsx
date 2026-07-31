import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import CaseHomeScreen from '../screens/CaseHomeScreen';
import CaseListScreen from '../screens/CaseListScreen';
import WelcomeScreen from '../screens/WelcomeScreen';
import type { CareCase, CareSession, Language } from '../types';

type RootStackParamList = {
  Cases: undefined;
  CaseHome: {
    caseId: string;
  };
};

const Stack = createNativeStackNavigator<RootStackParamList>();

export default function RootNavigator({
  session,
  onStart,
  onChangeLanguage,
  onReset,
}: {
  session: CareSession | null;
  onStart: (session: CareSession) => void;
  onChangeLanguage: (language: Language) => void;
  onReset: () => void;
}) {
  if (!session) {
    return <WelcomeScreen onStart={onStart} />;
  }

  return (
    <NavigationContainer>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Cases">
          {({ navigation }) => (
            <CaseListScreen
              mode={session.mode}
              preferredLanguage={session.preferredLanguage}
              onChangeLanguage={onChangeLanguage}
              onReset={onReset}
              onOpenCase={(careCase: CareCase) =>
                navigation.navigate('CaseHome', {
                  caseId: careCase.id,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="CaseHome">
          {({ navigation, route }) => (
            <CaseHomeScreen
              caseId={route.params.caseId}
              preferredLanguage={session.preferredLanguage}
              onBack={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
