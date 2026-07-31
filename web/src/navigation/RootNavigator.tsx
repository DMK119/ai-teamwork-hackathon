import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

import CaseHomeScreen from '../screens/CaseHomeScreen';
import CaseListScreen from '../screens/CaseListScreen';
import DocumentReviewScreen from '../screens/DocumentReviewScreen';
import DocumentTranslationScreen from '../screens/DocumentTranslationScreen';
import UploadDocumentScreen from '../screens/UploadDocumentScreen';
import WelcomeScreen from '../screens/WelcomeScreen';
import type { CareCase, CareSession, Language } from '../types';

type RootStackParamList = {
  Cases: undefined;
  CaseHome: {
    caseId: string;
  };
  UploadDocument: {
    caseId: string;
  };
  DocumentReview: {
    caseId: string;
    draftId: string;
  };
  DocumentTranslation: {
    caseId: string;
    documentId: string;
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
              onAddDocument={() =>
                navigation.navigate('UploadDocument', { caseId: route.params.caseId })
              }
              onOpenDocument={(documentId) =>
                navigation.navigate('DocumentTranslation', {
                  caseId: route.params.caseId,
                  documentId,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="DocumentTranslation">
          {({ navigation, route }) => (
            <DocumentTranslationScreen
              documentId={route.params.documentId}
              initialLanguage={session.preferredLanguage}
              onBack={() => navigation.goBack()}
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="UploadDocument">
          {({ navigation, route }) => (
            <UploadDocumentScreen
              caseId={route.params.caseId}
              actorType={session.mode}
              onCancel={() => navigation.goBack()}
              onDraftReady={(draftId) =>
                navigation.replace('DocumentReview', {
                  caseId: route.params.caseId,
                  draftId,
                })
              }
            />
          )}
        </Stack.Screen>
        <Stack.Screen name="DocumentReview">
          {({ navigation, route }) => (
            <DocumentReviewScreen
              draftId={route.params.draftId}
              actorType={session.mode}
              onCancel={() => navigation.goBack()}
              onFinished={() => navigation.navigate('CaseHome', { caseId: route.params.caseId })}
            />
          )}
        </Stack.Screen>
      </Stack.Navigator>
    </NavigationContainer>
  );
}
